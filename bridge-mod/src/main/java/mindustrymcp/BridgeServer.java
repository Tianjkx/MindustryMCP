package mindustrymcp;

import arc.util.Log;
import arc.util.serialization.Jval;
import mindustry.Vars;
import mindustry.core.Version;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 仅监听 127.0.0.1 的轻量行分隔 JSON-RPC Bridge TCP 服务。
 * 启动后写入 bridge-info.json 供 TypeScript MCP Server 自动发现与鉴权。
 */
public final class BridgeServer {
    private static final int MAX_LINE_LENGTH = 4 * 1024 * 1024; // 4 MiB 单行上限

    private final BridgeDispatcher dispatcher;
    private final String token;
    private final byte[] tokenBytes;
    private final int requestedPort;
    private final Path bridgeInfoPath;
    private final AtomicBoolean running = new AtomicBoolean(false);

    private ServerSocket serverSocket;
    private Thread acceptThread;
    private ExecutorService clientPool;

    public BridgeServer(BridgeDispatcher dispatcher) {
        this.dispatcher = dispatcher;
        String envToken = System.getenv("MINDUSTRY_MCP_TOKEN");
        this.token = (envToken != null && !envToken.isBlank()) ? envToken.trim() : generateToken();
        this.tokenBytes = this.token.getBytes(StandardCharsets.UTF_8);
        this.requestedPort = parsePort(System.getenv("MINDUSTRY_MCP_PORT"));
        this.bridgeInfoPath = resolveBridgeInfoPath();
    }

    public int getPort() {
        return serverSocket == null ? -1 : serverSocket.getLocalPort();
    }

    public Path getBridgeInfoPath() {
        return bridgeInfoPath;
    }

    public boolean isRunning() {
        return running.get();
    }

    /** 启动本地 TCP 服务并写入 bridge-info.json。 */
    public synchronized void start() throws IOException {
        if (running.get()) return;

        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        serverSocket = new ServerSocket(requestedPort, 16, loopback);
        clientPool = Executors.newCachedThreadPool(r -> {
            Thread t = new Thread(r, "mindustry-mcp-client");
            t.setDaemon(true);
            return t;
        });

        running.set(true);
        writeBridgeInfo();

        acceptThread = new Thread(this::acceptLoop, "mindustry-mcp-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();

        Log.info(
            "[MindustryMCP] Bridge 已启动: 127.0.0.1:@ | headless=@ | godMode=@ | info=@",
            getPort(),
            Vars.headless,
            dispatcher.isGodMode(),
            bridgeInfoPath.toAbsolutePath()
        );
    }

    /** 优雅停止服务并删除本实例写入的 bridge-info.json。 */
    public synchronized void stop() {
        if (!running.getAndSet(false)) return;

        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {}
            serverSocket = null;
        }
        if (clientPool != null) {
            clientPool.shutdownNow();
            clientPool = null;
        }
        deleteBridgeInfoQuietly();
        Log.info("[MindustryMCP] Bridge 已停止。");
    }

    private void acceptLoop() {
        while (running.get()) {
            try {
                Socket socket = serverSocket.accept();
                socket.setTcpNoDelay(true);
                clientPool.submit(() -> handleClient(socket));
            } catch (SocketException se) {
                if (running.get()) {
                    Log.warn("[MindustryMCP] Accept socket 异常: @", se.getMessage());
                }
                break;
            } catch (IOException ioe) {
                if (running.get()) {
                    Log.warn("[MindustryMCP] Accept IO 异常: @", ioe.getMessage());
                }
            }
        }
    }

    private void handleClient(Socket socket) {
        try (
            Socket s = socket;
            BufferedReader reader = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
            BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(s.getOutputStream(), StandardCharsets.UTF_8))
        ) {
            String line;
            while (running.get() && (line = readBoundedLine(reader)) != null) {
                if (line.isBlank()) continue;

                Jval response = processLine(line);
                writer.write(JsonUtil.stringifyCompact(response));
                writer.newLine();
                writer.flush();
            }
        } catch (IOException ignored) {
            // 客户端断开属于正常生命周期
        } catch (Throwable t) {
            Log.warn("[MindustryMCP] 客户端连接异常: @", t.getMessage());
        }
    }

    private String readBoundedLine(BufferedReader reader) throws IOException {
        StringBuilder sb = new StringBuilder();
        int ch;
        while ((ch = reader.read()) != -1) {
            if (ch == '\n') {
                return sb.toString();
            }
            if (ch == '\r') {
                continue;
            }
            if (sb.length() >= MAX_LINE_LENGTH) {
                throw new IOException("单行请求超出上限 " + MAX_LINE_LENGTH + " 字节");
            }
            sb.append((char) ch);
        }
        return sb.length() == 0 ? null : sb.toString();
    }

    private Jval processLine(String line) {
        // 解析、请求结构与 Token 鉴权的早期失败也返回最近主线程发布的会话快照。
        Jval req;
        try {
            req = JsonUtil.parse(line);
        } catch (Throwable t) {
            return JsonUtil.errResponse(
                Jval.NULL,
                "PARSE_ERROR",
                "JSON 解析失败: " + t.getMessage(),
                dispatcher.getSessionSnapshot()
            );
        }

        if (req == null || !req.isObject()) {
            return JsonUtil.errResponse(
                Jval.NULL,
                "INVALID_REQUEST",
                "请求必须为 JSON 对象",
                dispatcher.getSessionSnapshot()
            );
        }

        Jval id = req.has("id") ? req.get("id") : Jval.NULL;
        String providedToken = JsonUtil.getString(req, "token", "");
        if (!verifyToken(providedToken)) {
            return JsonUtil.errResponse(
                id,
                "UNAUTHORIZED",
                "Bridge Token 无效或缺失",
                dispatcher.getSessionSnapshot()
            );
        }

        String method = JsonUtil.getString(req, "method", "");
        Jval params = req.has("params") ? req.get("params") : JsonUtil.obj();
        return dispatcher.dispatch(id, method, params);
    }

    private boolean verifyToken(String provided) {
        if (provided == null || provided.isEmpty()) return false;
        return MessageDigest.isEqual(tokenBytes, provided.getBytes(StandardCharsets.UTF_8));
    }

    private void writeBridgeInfo() throws IOException {
        Path parent = bridgeInfoPath.toAbsolutePath().getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }

        Jval info = JsonUtil.obj();
        info.put("host", "127.0.0.1");
        info.put("port", getPort());
        info.put("token", token);
        info.put("pid", ProcessHandle.current().pid());
        info.put("headless", Vars.headless);
        info.put("godMode", dispatcher.isGodMode());
        info.put("version", Version.combined());
        info.put("number", Version.number);
        info.put("build", Version.build);
        info.put("dataDir", Vars.dataDirectory == null ? "" : Vars.dataDirectory.absolutePath());
        info.put("startedAt", Instant.now().toString());

        byte[] content = info.toString(Jval.Jformat.formatted).getBytes(StandardCharsets.UTF_8);
        Path tmp = bridgeInfoPath.resolveSibling(bridgeInfoPath.getFileName().toString() + ".tmp");
        Files.write(tmp, content);
        try {
            Files.move(tmp, bridgeInfoPath, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(tmp, bridgeInfoPath, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private void deleteBridgeInfoQuietly() {
        try {
            if (!Files.exists(bridgeInfoPath)) return;
            Jval info = Jval.read(Files.readString(bridgeInfoPath, StandardCharsets.UTF_8));
            if (info == null || info.isNull() || !info.has("pid")) return;
            if (info.get("pid").asLong() != ProcessHandle.current().pid()) return;
            if (info.has("token")) {
                Jval fileToken = info.get("token");
                if (fileToken == null || fileToken.isNull()) return;
                byte[] fileTokenBytes = fileToken.asString().getBytes(StandardCharsets.UTF_8);
                if (!MessageDigest.isEqual(tokenBytes, fileTokenBytes)) return;
            }
            Files.deleteIfExists(bridgeInfoPath);
        } catch (Exception ignored) {}
    }

    private static Path resolveBridgeInfoPath() {
        String envPath = System.getenv("MINDUSTRY_MCP_BRIDGE_FILE");
        if (envPath != null && !envPath.isBlank()) {
            return Path.of(envPath.trim());
        }
        String base = Vars.dataDirectory != null
            ? Vars.dataDirectory.absolutePath()
            : Path.of(System.getProperty("java.io.tmpdir")).toString();
        return Path.of(base, "mindustry-mcp", "bridge-info.json");
    }

    private static int parsePort(String raw) {
        if (raw == null || raw.isBlank()) return 0;
        try {
            int p = Integer.parseInt(raw.trim());
            return (p >= 0 && p <= 65535) ? p : 0;
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static String generateToken() {
        byte[] bytes = new byte[24];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }
}
