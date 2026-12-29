package com.hardvo_app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.LocationSettingsStatusCodes
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource

/**
 * Shows Google's in-app "Turn on location" dialog (the one Blinkit / Zepto use) when GPS is off,
 * instead of sending the user to Settings.
 *
 * promptEnable() resolves:
 *  - "enabled"     location is on (already, or the user tapped "Turn on")
 *  - "denied"      the user tapped "No thanks"
 *  - "unavailable" the dialog can't be shown on this phone (no Play Services etc.)
 */
class LocationEnablerModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private var pending: Promise? = null

  private val listener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != REQUEST_CODE) return
      val p = pending ?: return
      pending = null
      p.resolve(if (resultCode == Activity.RESULT_OK || isOn()) "enabled" else "denied")
    }
  }

  init {
    context.addActivityEventListener(listener)
  }

  override fun getName() = "LocationEnabler"

  private fun isOn(): Boolean {
    val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return false
    return LocationManagerCompat.isLocationEnabled(lm)
  }

  @ReactMethod
  fun isEnabled(promise: Promise) = promise.resolve(isOn())

  @ReactMethod
  fun promptEnable(promise: Promise) {
    if (isOn()) {
      promise.resolve("enabled")
      return
    }
    val activity = context.currentActivity
    if (activity == null) {
      promise.resolve("unavailable")
      return
    }
    // A second tap while the dialog is already open: let the first call answer.
    pending?.resolve("denied")
    pending = null

    val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 10_000L).build()
    val settings = LocationSettingsRequest.Builder().addLocationRequest(request).setAlwaysShow(true).build()
    LocationServices.getSettingsClient(activity)
      .checkLocationSettings(settings)
      .addOnSuccessListener { promise.resolve("enabled") }
      .addOnFailureListener { e ->
        val code = (e as? ApiException)?.statusCode
        if (e is ResolvableApiException && code == CommonStatusCodes.RESOLUTION_REQUIRED) {
          try {
            pending = promise
            e.startResolutionForResult(activity, REQUEST_CODE)
          } catch (_: Exception) {
            pending = null
            promise.resolve("unavailable")
          }
        } else {
          promise.resolve(if (code == LocationSettingsStatusCodes.SETTINGS_CHANGE_UNAVAILABLE) "unavailable" else if (isOn()) "enabled" else "unavailable")
        }
      }
  }

  /**
   * One fresh position from Google's fused provider (GPS + Wi-Fi + mobile network).
   * Used instead of @react-native-community/geolocation's getCurrentPosition, which gives up at once when
   * GPS was only just turned on ("location not available") and ignores the timeout.
   * Falls back to the last known position (≤ 10 min old). Rejects "permission" / "unavailable".
   */
  @ReactMethod
  fun getPosition(highAccuracy: Boolean, timeoutMs: Double, promise: Promise) {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (!fine && !coarse) {
      promise.reject("permission", "Location permission denied.")
      return
    }
    try {
      val client = LocationServices.getFusedLocationProviderClient(context)
      val request = CurrentLocationRequest.Builder()
        .setPriority(if (highAccuracy && fine) Priority.PRIORITY_HIGH_ACCURACY else Priority.PRIORITY_BALANCED_POWER_ACCURACY)
        .setDurationMillis(timeoutMs.toLong().coerceIn(3_000L, 60_000L))
        .setMaxUpdateAgeMillis(60_000L)
        .build()
      val lastKnown = {
        client.lastLocation
          .addOnSuccessListener { l ->
            if (l != null && System.currentTimeMillis() - l.time < 10 * 60_000L) promise.resolve(toMap(l))
            else promise.reject("unavailable", "Could not get a location fix.")
          }
          .addOnFailureListener { promise.reject("unavailable", "Could not get a location fix.") }
      }
      client.getCurrentLocation(request, CancellationTokenSource().token)
        .addOnSuccessListener { l -> if (l != null) promise.resolve(toMap(l)) else lastKnown() }
        .addOnFailureListener { lastKnown() }
    } catch (e: SecurityException) {
      promise.reject("permission", "Location permission denied.")
    } catch (e: Exception) {
      promise.reject("unavailable", e.message ?: "Location unavailable.")
    }
  }

  private fun toMap(l: Location) = Arguments.createMap().apply {
    putDouble("latitude", l.latitude)
    putDouble("longitude", l.longitude)
    putDouble("accuracy", l.accuracy.toDouble())
  }

  companion object {
    private const val REQUEST_CODE = 4127
  }
}

class LocationEnablerPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(LocationEnablerModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
