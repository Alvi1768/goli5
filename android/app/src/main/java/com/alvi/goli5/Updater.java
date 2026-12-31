package com.alvi.goli5;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.app.ProgressDialog;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Looks for a newer release on GitHub, downloads it and hands it to Android's installer. */
class Updater {
    private static final String LATEST = "https://api.github.com/repos/Alvi1768/goli5/releases/latest";
    private static final String STATUS = "com.alvi.goli5.INSTALL_STATUS";

    private final Activity app;
    private String apkUrl;
    private long apkSize;
    private boolean waitingForPermission;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) app.startActivity(confirm);
            } else if (status != PackageInstaller.STATUS_SUCCESS && status != PackageInstaller.STATUS_FAILURE_ABORTED) {
                toast("Update could not be installed. " + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            }
        }
    };

    Updater(Activity activity) {
        app = activity;
        IntentFilter filter = new IntentFilter(STATUS);
        if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        else app.registerReceiver(receiver, filter);
    }

    void close() { app.unregisterReceiver(receiver); }

    /** Silent when offline or already up to date. */
    void check() {
        new Thread(() -> {
            try {
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                try (InputStream in = open(LATEST).getInputStream()) { copy(in, body, null, 0); }
                JSONObject release = new JSONObject(body.toString("UTF-8"));
                int latest = Integer.parseInt(release.getString("tag_name").replace("apk-", ""));
                int installed = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionCode;
                JSONArray assets = release.getJSONArray("assets");
                if (latest <= installed || assets.length() == 0) return;
                apkUrl = assets.getJSONObject(0).getString("browser_download_url");
                apkSize = assets.getJSONObject(0).getLong("size");
                app.runOnUiThread(this::offer);
            } catch (Exception ignored) {
                // No internet: the game still works.
            }
        }).start();
    }

    /** Called when the player returns from the "install unknown apps" screen. */
    void resume() {
        if (!waitingForPermission) return;
        waitingForPermission = false;
        offer();
    }

    private void offer() {
        if (app.isFinishing()) return;
        new AlertDialog.Builder(app)
                .setTitle("Update available")
                .setMessage("A new version of GOLI 5 is ready.")
                .setPositiveButton("Update", (dialog, which) -> start())
                .setNegativeButton("Later", null)
                .show();
    }

    private void start() {
        if (Build.VERSION.SDK_INT >= 26 && !app.getPackageManager().canRequestPackageInstalls()) {
            waitingForPermission = true;
            toast("Allow GOLI 5 to install updates, then press back.");
            app.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.getPackageName())));
            return;
        }
        ProgressDialog progress = new ProgressDialog(app);
        progress.setTitle("Downloading update");
        progress.setProgressStyle(ProgressDialog.STYLE_HORIZONTAL);
        progress.setMax(100);
        progress.setCancelable(false);
        progress.show();
        new Thread(() -> {
            try {
                install(progress);
            } catch (Exception e) {
                app.runOnUiThread(() -> toast("Download failed. Check your internet and reopen the game."));
            } finally {
                app.runOnUiThread(progress::dismiss);
            }
        }).start();
    }

    private void install(ProgressDialog progress) throws IOException {
        PackageInstaller installer = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(app.getPackageName());
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = open(apkUrl).getInputStream(); OutputStream out = session.openWrite("goli5.apk", 0, apkSize)) {
                if (copy(in, out, progress, apkSize) != apkSize) throw new IOException("Incomplete download");
                session.fsync(out);
            } catch (IOException e) {
                session.abandon();
                throw e;
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            Intent status = new Intent(STATUS).setPackage(app.getPackageName());
            session.commit(PendingIntent.getBroadcast(app, id, status, flags).getIntentSender());
        }
    }

    private static HttpURLConnection open(String address) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setRequestProperty("User-Agent", "goli5");
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        return c;
    }

    private long copy(InputStream in, OutputStream out, ProgressDialog progress, long total) throws IOException {
        byte[] buffer = new byte[16384];
        long done = 0;
        for (int n; (n = in.read(buffer)) > 0; ) {
            out.write(buffer, 0, n);
            done += n;
            if (progress != null) {
                int percent = (int) (done * 100 / total);
                app.runOnUiThread(() -> progress.setProgress(percent));
            }
        }
        return done;
    }

    private void toast(String text) { Toast.makeText(app, text, Toast.LENGTH_LONG).show(); }
}
