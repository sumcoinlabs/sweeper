package com.sweepermobile

import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.io.IOException

class SafeteedPhotoSaver(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "SafeteedPhotoSaver"

  @ReactMethod
  fun savePhoto(path: String, promise: Promise) {
    Thread {
      val resolver = reactApplicationContext.contentResolver
      var inserted: Uri? = null
      try {
        val source = File(path.removePrefix("file://"))
        if (!source.isFile) throw IOException("This photo is no longer available.")
        val ext = source.extension.lowercase().ifEmpty { "jpg" }
        val mime = when (ext) {
          "heic" -> "image/heic"
          "png" -> "image/png"
          else -> "image/jpeg"
        }
        val values = ContentValues().apply {
          put(MediaStore.Images.Media.DISPLAY_NAME, "Safeteed-" + System.currentTimeMillis() + "." + ext)
          put(MediaStore.Images.Media.MIME_TYPE, mime)
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Safeteed")
            put(MediaStore.Images.Media.IS_PENDING, 1)
          }
        }
        val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
          ?: throw IOException("Could not create a photo.")
        inserted = uri
        val output = resolver.openOutputStream(uri)
          ?: throw IOException("Could not open the photo.")
        output.use { out -> source.inputStream().use { input -> input.copyTo(out) } }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          resolver.update(uri, ContentValues().apply {
            put(MediaStore.Images.Media.IS_PENDING, 0)
          }, null, null)
        }
        promise.resolve(true)
      } catch (error: Exception) {
        inserted?.let { uri ->
          try {
            resolver.delete(uri, null, null)
          } catch (_: Exception) {
            // Keep the original error.
          }
        }
        promise.reject("save_failed", error.message ?: "Could not save to Photos.", error)
      }
    }.start()
  }
}

class SafeteedPhotoSaverPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(SafeteedPhotoSaver(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext
  ): List<ViewManager<*, *>> = emptyList()
}
