package mindustrymcp;

import arc.Core;
import arc.files.Fi;
import arc.util.serialization.Jval;
import mindustry.Vars;

import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;

/**
 * Phase 5 客户端专用功能处理器（使用反射隔离，保证兼容 server-release.jar 编译期无客户端依赖）：
 * - capture_viewport：截取当前客户端 OpenGL 视口为 PNG 图片
 * - camera_look_at：移动客户端摄像机到指定地图坐标，便于观战与截图构图
 */
public final class ClientHandlers {
    private ClientHandlers() {}

    public static void registerAll(BridgeDispatcher dispatcher) {
        dispatcher.register("capture_viewport", ClientHandlers::captureViewport);
        dispatcher.register("camera_look_at", ClientHandlers::cameraLookAt);
    }

    private static Jval captureViewport(Jval params) throws Exception {
        if (Vars.headless || Core.graphics == null) {
            throw new BridgeDispatcher.BridgeException(
                "CLIENT_ONLY",
                "capture_viewport 仅在可视化客户端模式下可用，当前为 headless 无头服务端。"
            );
        }

        int width = Core.graphics.getBackBufferWidth();
        int height = Core.graphics.getBackBufferHeight();
        if (width <= 0 || height <= 0) {
            width = Core.graphics.getWidth();
            height = Core.graphics.getHeight();
        }
        if (width <= 0 || height <= 0) {
            throw new BridgeDispatcher.BridgeException("INVALID_VIEWPORT", "客户端视口尚未就绪。");
        }

        String requestedPath = JsonUtil.getString(params, "outputPath", "").trim();
        Path outPath;
        if (!requestedPath.isEmpty()) {
            outPath = Path.of(requestedPath);
        } else {
            String stamp = Instant.now().toString().replace(":", "-").replace(".", "-");
            String base = Vars.dataDirectory != null
                ? Vars.dataDirectory.absolutePath()
                : System.getProperty("java.io.tmpdir");
            outPath = Path.of(base, "mindustry-mcp", "screenshots", "viewport-" + stamp + ".png");
        }

        Path parent = outPath.toAbsolutePath().getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }

        // 通过反射调用 arc.util.ScreenUtils.getFrameBufferPixmap(0, 0, w, h, true) 并写入 PNG
        Class<?> screenUtils = Class.forName("arc.util.ScreenUtils");
        Method getPixmap = screenUtils.getMethod(
            "getFrameBufferPixmap",
            int.class,
            int.class,
            int.class,
            int.class,
            boolean.class
        );
        Object pixmap = getPixmap.invoke(null, 0, 0, width, height, true);

        Class<?> pixmapClass = pixmap.getClass();
        Class<?> pixmapIo = Class.forName("arc.graphics.PixmapIO");
        Method writePng = pixmapIo.getMethod("writePng", Fi.class, pixmapClass);
        Fi fi = new Fi(outPath.toAbsolutePath().toString());
        try {
            writePng.invoke(null, fi, pixmap);
        } finally {
            try {
                Method dispose = pixmapClass.getMethod("dispose");
                dispose.invoke(pixmap);
            } catch (Throwable ignored) {}
        }

        Jval res = JsonUtil.obj();
        res.put("captured", true);
        res.put("path", outPath.toAbsolutePath().toString());
        res.put("width", width);
        res.put("height", height);
        res.put("sizeBytes", Files.size(outPath));
        return res;
    }

    private static Jval cameraLookAt(Jval params) {
        if (Vars.headless || Core.camera == null) {
            throw new BridgeDispatcher.BridgeException(
                "CLIENT_ONLY",
                "camera_look_at 仅在可视化客户端模式下可用。"
            );
        }
        int x = JsonUtil.getInt(params, "x", Vars.world.width() / 2);
        int y = JsonUtil.getInt(params, "y", Vars.world.height() / 2);
        float wx = x * Vars.tilesize + Vars.tilesize / 2f;
        float wy = y * Vars.tilesize + Vars.tilesize / 2f;
        Core.camera.position.set(wx, wy);

        Jval res = JsonUtil.obj();
        res.put("moved", true);
        res.put("x", x);
        res.put("y", y);
        return res;
    }
}
