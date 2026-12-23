plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "com.askforatime.app"
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        // Permanent once the app is on Google Play.
        applicationId = "com.askforatime.app"
        minSdk = 26
        targetSdk = 37
        // Google Play takes each build number once, and only upwards.
        versionCode = providers.environmentVariable("BUILD_NUMBER").map(String::toInt).getOrElse(1)
        versionName = "0.5.1" // x-release-please-version
    }

    // Only a release build on GitHub has the upload key. Everywhere else a release stays unsigned.
    val uploadKey = providers.environmentVariable("UPLOAD_KEYSTORE").orNull?.let { keystore ->
        signingConfigs.create("upload") {
            storeFile = file(keystore)
            storePassword = providers.environmentVariable("UPLOAD_KEYSTORE_PASSWORD").get()
            keyAlias = "upload"
            keyPassword = storePassword
        }
    }

    buildTypes {
        release {
            signingConfig = uploadKey
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures.compose = true

    testOptions.unitTests {
        isIncludeAndroidResources = true
        all {
            it.systemProperty("contract", rootDir.resolve("../contract").path)
            it.systemProperty("screens", layout.buildDirectory.dir("screens").get().asFile.path)
        }
    }

    lint {
        warningsAsErrors = true
        // Newer versions of tools and libraries come out without a change here.
        disable += setOf("AndroidGradlePluginVersion", "GradleDependency", "NewerVersionAvailable", "OldTargetApi")
    }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.material3)
    implementation(libs.compose.ui)
    implementation(libs.activity.compose)
    implementation(libs.browser)
    implementation(libs.core)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.lifecycle.viewmodel)
    implementation(libs.serialization.json)

    debugImplementation(libs.compose.ui.test.manifest)

    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
}
