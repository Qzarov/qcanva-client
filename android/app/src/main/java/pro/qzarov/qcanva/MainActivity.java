package pro.qzarov.qcanva;

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import pro.qzarov.qcanva.notifications.QSpaceNotificationsPlugin;
import pro.qzarov.qcanva.qspace.QSpaceAgentPlugin;
import pro.qzarov.qcanva.shell.QSpaceShellPlugin;
import pro.qzarov.qcanva.upload.NativeUploadPlugin;
import pro.qzarov.qcanva.upload.RecordingChromeClient;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge is created.
        registerPlugin(QSpaceAgentPlugin.class);
        registerPlugin(NativeUploadPlugin.class);
        registerPlugin(QSpaceShellPlugin.class);
        registerPlugin(QSpaceNotificationsPlugin.class);
        super.onCreate(savedInstanceState);
        boolean systemLightMode =
            (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                != Configuration.UI_MODE_NIGHT_YES;
        QSpaceShellPlugin.applySystemBars(getWindow(), systemLightMode);
        // Notes the files picked for the page, so they upload natively (in the
        // background, streamed from disk). Set before the activity starts: the
        // client registers its activity-result launchers in its constructor.
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().setWebChromeClient(new RecordingChromeClient(bridge));
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        setIntent(intent);
        super.onNewIntent(intent);
    }
}
