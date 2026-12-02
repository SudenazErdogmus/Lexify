package com.sudenazerdogmus.lexify

import android.content.Intent
import android.net.Uri
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Promise

class PaytakGameModule(
    private val context: ReactApplicationContext
) : ReactContextBaseJavaModule(context) {

    override fun getName(): String = "PaytakGame"

    @ReactMethod
    fun openGameWithSession(
        userId: String,
        gameToken: String,
        apiBaseUrl: String,
        promise: Promise
    ) {

        val activity = context.currentActivity

        if (activity == null) {
            promise.reject(
                "NO_ACTIVITY",
                "Lexify ekranı bulunamadı."
            )
            return
        }

        if (
            userId.isBlank() ||
            gameToken.isBlank() ||
            gameToken.length > 8192
        ) {
            promise.reject(
                "INVALID_SESSION",
                "Geçerli oyun oturumu bulunamadı."
            )
            return
        }

        val uri = Uri.parse(apiBaseUrl)

        val validUrl =
            !uri.host.isNullOrBlank() &&
            (
                uri.scheme == "https" ||
                (BuildConfig.DEBUG && uri.scheme == "http")
            ) &&
            uri.userInfo == null &&
            uri.query == null &&
            uri.fragment == null

        if (!validUrl) {
            promise.reject(
                "INVALID_API",
                "Geçersiz sunucu adresi."
            )
            return
        }

        activity.runOnUiThread {

            try {

                val intent = Intent()

                intent.setClassName(
                    activity.packageName,
                    "com.unity3d.player.UnityPlayerGameActivity"
                )

                intent.putExtra(
                    "paytak_user_id",
                    userId
                )

                intent.putExtra(
                    "paytak_game_token",
                    gameToken
                )

                intent.putExtra(
                    "paytak_api_base",
                    apiBaseUrl.trimEnd('/')
                )

                activity.startActivity(intent)

                promise.resolve(true)

            } catch (e: Exception) {

                promise.reject(
                    "PAYTAK_OPEN_FAILED",
                    "PaytakWorld açılamadı."
                )
            }
        }
    }
}