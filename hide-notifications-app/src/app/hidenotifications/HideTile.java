package app.hidenotifications;

import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** The button in the notification panel. */
public class HideTile extends TileService {
    @Override
    public void onStartListening() {
        Hider.sync(this);
        refresh();
    }

    @Override
    public void onClick() {
        if (Hider.isOn(this)) {
            // From the lock screen, ask for the PIN or fingerprint before showing anything.
            if (isLocked()) {
                unlockAndRun(this::turnOff);
            } else {
                turnOff();
            }
        } else if (Hider.isReady(this)) {
            Hider.turnOn(this);
            refresh();
        } else {
            openSetup();
        }
    }

    private void turnOff() {
        Hider.turnOff(this);
        refresh();
    }

    @SuppressWarnings("deprecation")
    private void openSetup() {
        Intent intent = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(
                    this, 0, intent, PendingIntent.FLAG_IMMUTABLE));
        } else {
            startActivityAndCollapse(intent);
        }
    }

    private void refresh() {
        Tile tile = getQsTile();
        if (tile == null) return;
        boolean on = Hider.isOn(this);
        tile.setState(on ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        tile.setSubtitle(on ? "On" : Hider.isReady(this) ? "Off" : "Tap to set up");
        tile.updateTile();
    }
}
