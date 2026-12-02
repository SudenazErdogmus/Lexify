package com.unity3d.player;

import android.annotation.TargetApi;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.SurfaceView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.core.view.ViewCompat;

import com.google.androidgamesdk.GameActivity;

public class UnityPlayerGameActivity extends GameActivity
        implements IUnityPlayerLifecycleEvents,
        IUnityPermissionRequestSupport,
        IUnityPlayerSupport {

    protected UnityPlayerForGameActivity mUnityPlayer;

    private Button lexifyBackButton;
    private boolean returningToLexify = false;

    static {
        System.loadLibrary("game");
    }

    class GameActivitySurfaceView
            extends InputEnabledSurfaceView {

        GameActivity mGameActivity;

        public GameActivitySurfaceView(GameActivity activity) {
            super(activity);
            mGameActivity = activity;
        }

        @Override
        public boolean onCapturedPointerEvent(MotionEvent event) {
            return mGameActivity.onTouchEvent(event);
        }
    }

    protected String updateUnityCommandLineArguments(
            String cmdLine) {
        return cmdLine;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        addLexifyBackButton();
    }

    private int dp(float value) {
        return Math.round(
            value * getResources()
                .getDisplayMetrics().density
        );
    }

    private void addLexifyBackButton() {

        if (lexifyBackButton != null) return;

        FrameLayout frameLayout =
            findViewById(contentViewId);

        if (frameLayout == null) return;

        lexifyBackButton = new Button(this);

        lexifyBackButton.setText("Lexify'a Dön");
        lexifyBackButton.setAllCaps(false);
        lexifyBackButton.setTextSize(13);
        lexifyBackButton.setTextColor(
            Color.rgb(78, 55, 34)
        );

        lexifyBackButton.setTypeface(
            Typeface.DEFAULT,
            Typeface.BOLD
        );

        GradientDrawable background =
            new GradientDrawable();

        background.setColor(
            Color.rgb(250, 235, 203)
        );

        background.setCornerRadius(dp(10));

        background.setStroke(
            dp(1),
            Color.rgb(161, 129, 85)
        );

        lexifyBackButton.setBackground(background);

        lexifyBackButton.setMinHeight(0);
        lexifyBackButton.setMinimumHeight(0);

        lexifyBackButton.setPadding(
            dp(16), 0, dp(16), 0
        );

        lexifyBackButton.setElevation(dp(12));

        FrameLayout.LayoutParams params =
            new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                dp(36)
            );

        params.gravity =
            Gravity.TOP | Gravity.CENTER_HORIZONTAL;

        params.topMargin = dp(12);

        frameLayout.addView(
            lexifyBackButton,
            params
        );

        lexifyBackButton.setOnClickListener(
            view -> returnToLexify()
        );

        lexifyBackButton.bringToFront();
    }

    public void returnToLexify() {

        runOnUiThread(() -> {

            if (returningToLexify || isFinishing())
                return;

            returningToLexify = true;

            try {

                Intent intent = new Intent();

                intent.setClassName(
                    getPackageName(),
                    "com.sudenazerdogmus.lexify.MainActivity"
                );

                intent.addFlags(
                    Intent.FLAG_ACTIVITY_CLEAR_TOP |
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
                );

                startActivity(intent);

                finish();

            } catch (Exception exception) {

                returningToLexify = false;

                Toast.makeText(
                    this,
                    "Lexify açılamadı. Tekrar deneyin.",
                    Toast.LENGTH_SHORT
                ).show();
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {

        if (event.getKeyCode() ==
                KeyEvent.KEYCODE_BACK) {

            if (event.getAction() ==
                    KeyEvent.ACTION_UP) {

                returnToLexify();
            }

            return true;
        }

        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onBackPressed() {
        returnToLexify();
    }

    @Override
    public UnityPlayerForGameActivity
            getUnityPlayerConnection() {

        return mUnityPlayer;
    }

    private void applyInsetListener(
            SurfaceView surfaceView) {

        surfaceView.getViewTreeObserver()
            .addOnGlobalLayoutListener(
                () -> onApplyWindowInsets(
                    surfaceView,
                    ViewCompat.getRootWindowInsets(
                        getWindow().getDecorView()
                    )
                )
            );
    }

    @Override
    protected InputEnabledSurfaceView createSurfaceView() {

        return new GameActivitySurfaceView(this);
    }

    @Override
    protected void onCreateSurfaceView() {

        super.onCreateSurfaceView();

        FrameLayout frameLayout =
            findViewById(contentViewId);

        applyInsetListener(mSurfaceView);

        mSurfaceView.setId(
            UnityPlayerForGameActivity
                .getUnityViewIdentifier(this)
        );

        String cmdLine =
            updateUnityCommandLineArguments(
                getIntent().getStringExtra("unity")
            );

        getIntent().putExtra("unity", cmdLine);

        mUnityPlayer =
            new UnityPlayerForGameActivity(
                this,
                frameLayout,
                mSurfaceView,
                this
            );
    }

    @Override
    public void onUnityPlayerUnloaded() {
        returnToLexify();
    }

    @Override
    public void onUnityPlayerQuitted() {
    }

    @Override
    protected void onDestroy() {

        if (mUnityPlayer != null)
            mUnityPlayer.destroy();

        super.onDestroy();
    }

    @Override
    protected void onStop() {

        if (mUnityPlayer != null)
            mUnityPlayer.onStop();

        super.onStop();
    }

    @Override
    protected void onStart() {

        if (mUnityPlayer != null)
            mUnityPlayer.onStart();

        super.onStart();
    }

    @Override
    protected void onPause() {

        if (mUnityPlayer != null)
            mUnityPlayer.onPause();

        super.onPause();
    }

    @Override
    protected void onResume() {

        if (mUnityPlayer != null)
            mUnityPlayer.onResume();

        super.onResume();

        if (lexifyBackButton != null) {

            lexifyBackButton.post(
                () -> lexifyBackButton.bringToFront()
            );
        }
    }

    @Override
    public void onConfigurationChanged(
            Configuration newConfig) {

        if (mUnityPlayer != null)
            mUnityPlayer.configurationChanged(newConfig);

        super.onConfigurationChanged(newConfig);
    }

    @Override
    public void onWindowFocusChanged(
            boolean hasFocus) {

        if (mUnityPlayer != null)
            mUnityPlayer.windowFocusChanged(hasFocus);

        super.onWindowFocusChanged(hasFocus);

        if (hasFocus && lexifyBackButton != null)
            lexifyBackButton.bringToFront();
    }

    @Override
    protected void onNewIntent(Intent intent) {

        super.onNewIntent(intent);

        setIntent(intent);

        if (mUnityPlayer != null)
            mUnityPlayer.newIntent(intent);
    }

    @Override
    @TargetApi(Build.VERSION_CODES.M)
    public void requestPermissions(
            PermissionRequest request) {

        if (mUnityPlayer != null)
            mUnityPlayer.addPermissionRequest(request);
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            String[] permissions,
            int[] grantResults) {

        super.onRequestPermissionsResult(
            requestCode,
            permissions,
            grantResults
        );

        if (mUnityPlayer != null) {

            mUnityPlayer.permissionResponse(
                this,
                requestCode,
                permissions,
                grantResults
            );
        }
    }
}