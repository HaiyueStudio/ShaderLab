package org.haiyue.shaderlab;

import android.os.Handler;
import android.os.Looper;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;

/** Read GitHub sources off the UI thread and enforce the limit before retaining each chunk. */
public final class CatalogHttp {
    public interface Listener {
        void complete(String text, int status, int error);
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Listener listener;
    private volatile boolean cancelled;
    private volatile HttpURLConnection connection;

    public CatalogHttp(Listener listener) {
        this.listener = listener;
    }

    public void start(String url, String accept, int limit) {
        new Thread(() -> read(url, accept, limit), "shaderlab-github").start();
    }

    public void cancel() {
        cancelled = true;
        HttpURLConnection active = connection;
        if (active != null) new Thread(active::disconnect, "shaderlab-github-cancel").start();
    }

    private void read(String address, String accept, int limit) {
        int status = 0;
        try {
            if (cancelled) return;
            URL url = new URL(address);
            if (!"https".equals(url.getProtocol())) throw new IllegalArgumentException("Expected HTTPS");
            HttpURLConnection active = (HttpURLConnection) url.openConnection();
            connection = active;
            if (cancelled) return;
            active.setInstanceFollowRedirects(false);
            active.setConnectTimeout(15000);
            active.setReadTimeout(15000);
            active.setUseCaches(false);
            active.setRequestProperty("User-Agent", "Haiyue-ShaderLab");
            active.setRequestProperty("Accept", accept);
            status = active.getResponseCode();
            if (status != 200) { result(null, status, 0); return; }
            if (active.getContentLength() > limit) { result(null, status, 1); return; }
            try (InputStream input = active.getInputStream();
                 ByteArrayOutputStream bytes = new ByteArrayOutputStream(Math.min(limit, 8192))) {
                byte[] chunk = new byte[8192];
                int count;
                while (!cancelled && (count = input.read(chunk)) != -1) {
                    if (count > limit - bytes.size()) { result(null, status, 1); return; }
                    bytes.write(chunk, 0, count);
                }
                if (cancelled) return;
                if (bytes.size() == 0) { result(null, status, 2); return; }
                String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes.toByteArray())).toString();
                result(text, status, 0);
            }
        } catch (CharacterCodingException invalid) {
            result(null, status, 2);
        } catch (Exception failure) {
            result(null, status, 3);
        } finally {
            HttpURLConnection active = connection;
            connection = null;
            if (active != null) active.disconnect();
        }
    }

    private void result(String text, int status, int error) {
        if (!cancelled) main.post(() -> {
            if (!cancelled) listener.complete(text, status, error);
        });
    }
}
