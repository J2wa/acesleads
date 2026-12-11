package com.acesintelligence.leads;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.List;
import java.util.Map;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class ApiClient {
    private static final String ORIGIN = "https://leads.acesintelligence.xyz";
    private static final String SESSION = "aces_leads_session";
    private static final String KEY_ALIAS = "aces_leads_native_session";

    private final SharedPreferences preferences;
    private String cookie;

    ApiClient(Context context) {
        preferences = context.getSharedPreferences("session", Context.MODE_PRIVATE);
        restore();
    }

    boolean hasSession() {
        return cookie != null;
    }

    void signIn(String email, String password) throws Exception {
        request("POST", "/api/auth/login", new JSONObject().put("email", email).put("password", password));
        if (!hasSession()) throw new IOException("Sign-in did not return a session.");
    }

    void signOut() {
        clearSession();
    }

    JSONObject get(String path) throws Exception {
        return request("GET", path, null);
    }

    JSONObject request(String method, String path, JSONObject payload) throws Exception {
        if (!path.startsWith("/api/")) throw new IOException("Invalid workspace request.");
        HttpURLConnection connection = (HttpURLConnection) URI.create(ORIGIN + path).toURL().openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(25000);
            connection.setUseCaches(false);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Accept", "application/json");
            if (cookie != null) connection.setRequestProperty("Cookie", SESSION + "=" + cookie);
            if (payload != null) {
                byte[] body = payload.toString().getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body);
                }
            }

            int status = connection.getResponseCode();
            boolean success = status >= 200 && status < 300;
            String text = read(success ? connection.getInputStream() : connection.getErrorStream());
            JSONObject response;
            try {
                response = new JSONObject(text);
            } catch (org.json.JSONException ignored) {
                if (success) throw new IOException("ACES Leads returned an unexpected response.");
                response = new JSONObject();
            }
            if (!success) {
                if (status == 401 && !path.equals("/api/auth/login")) clearSession();
                throw new ApiException(status, response.optString("error", "Workspace request failed (" + status + ")."));
            }
            if (path.equals("/api/auth/login")) {
                for (Map.Entry<String, List<String>> header : connection.getHeaderFields().entrySet()) {
                    if (!"Set-Cookie".equalsIgnoreCase(header.getKey())) continue;
                    for (String value : header.getValue()) {
                        if (!value.startsWith(SESSION + "=")) continue;
                        String token = value.split(";", 2)[0].substring(SESSION.length() + 1);
                        if (token.matches("[A-Za-z0-9._-]+")) saveSession(token);
                    }
                }
            }
            return response;
        } finally {
            connection.disconnect();
        }
    }

    private static String read(InputStream stream) throws IOException {
        if (stream == null) return "";
        try (InputStream input = stream; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (output.size() + count > 24 * 1024 * 1024) {
                    throw new IOException("The workspace response is too large for this app.");
                }
                output.write(buffer, 0, count);
            }
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(KEY_ALIAS)) return (SecretKey) store.getKey(KEY_ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    private void saveSession(String token) {
        cookie = token;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            preferences.edit()
                    .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                    .putString("ciphertext", Base64.encodeToString(
                            cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP))
                    .commit();
        } catch (Exception ignored) {
            // Keep the session in memory when the device keystore is unavailable.
            preferences.edit().clear().commit();
        }
    }

    private void restore() {
        String encrypted = preferences.getString("ciphertext", null);
        String iv = preferences.getString("iv", null);
        if (encrypted == null || iv == null) return;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
            cookie = new String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception ignored) {
            clearSession();
        }
    }

    private void clearSession() {
        cookie = null;
        preferences.edit().clear().commit();
    }

    static final class ApiException extends IOException {
        private static final long serialVersionUID = 1L;
        final int status;

        ApiException(int status, String message) {
            super(message);
            this.status = status;
        }
    }
}
