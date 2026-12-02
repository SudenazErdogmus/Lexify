package com.sudenazerdogmus.lexify

import android.app.Application
import android.app.ActivityManager
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.os.Process

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactPackage
import com.facebook.react.ReactHost
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint

import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoReactHostFactory

class MainApplication : Application(), ReactApplication {

    private fun isPaytakProcess(): Boolean {

        val processName = if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
        ) {
            Application.getProcessName()
        } else {
            val manager = getSystemService(
                Context.ACTIVITY_SERVICE
            ) as ActivityManager

            manager.runningAppProcesses
                ?.firstOrNull {
                    it.pid == Process.myPid()
                }
                ?.processName
        }

        return processName == "$packageName:paytak"
    }

    override val reactHost: ReactHost by lazy {
        ExpoReactHostFactory.getDefaultReactHost(
            context = applicationContext,
            packageList =
                PackageList(this).packages.apply {
                    add(PaytakGamePackage())
                }
        )
    }

    override fun onCreate() {
        super.onCreate()

        if (isPaytakProcess()) {
            return
        }

        DefaultNewArchitectureEntryPoint.releaseLevel = try {
            ReleaseLevel.valueOf(
                BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase()
            )
        } catch (e: IllegalArgumentException) {
            ReleaseLevel.STABLE
        }

        loadReactNative(this)

        ApplicationLifecycleDispatcher.onApplicationCreate(this)
    }

    override fun onConfigurationChanged(
        newConfig: Configuration
    ) {
        super.onConfigurationChanged(newConfig)

        if (!isPaytakProcess()) {
            ApplicationLifecycleDispatcher.onConfigurationChanged(
                this,
                newConfig
            )
        }
    }
}