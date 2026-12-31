plugins { id("com.android.application") }
android {
    namespace = "com.tuanphong.mediaplayer"
    compileSdk = 37
    defaultConfig {
        applicationId = "com.tuanphong.mediaplayer"
        minSdk = 26
        targetSdk = 37
        versionCode = (System.getenv("VERSION_CODE") ?: "10").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "1.0.10"
    }
    signingConfigs {
        create("rel") {
            val ksPath = System.getenv("KEYSTORE_PATH") ?: ""
            if (ksPath.isNotEmpty()) {
                storeFile = file(ksPath)
                storePassword = System.getenv("KEYSTORE_PASSWORD") ?: ""
                keyAlias = System.getenv("KEY_ALIAS") ?: ""
                keyPassword = System.getenv("KEY_PASSWORD") ?: ""
            }
        }
    }
    buildTypes {
        release {
            val ksPath = System.getenv("KEYSTORE_PATH") ?: ""
            if (ksPath.isNotEmpty()) {
                signingConfig = signingConfigs.getByName("rel")
            }
            isMinifyEnabled = false
        }
    }
    buildFeatures { buildConfig = true }
    flavorDimensions += "edition"
    productFlavors {
        create("std") {
            dimension = "edition"
            buildConfigField("String", "APP_URL", "\"https://tuanphong3108.github.io/music-player/index.html?android=true\"")
            manifestPlaceholders["appLabel"] = "Media Player"
            manifestPlaceholders["appIcon"] = "@mipmap/ic_launcher_md3e"
        }
        create("md1") {
            dimension = "edition"
            applicationIdSuffix = ".md1"
            versionNameSuffix = "-md1"
            buildConfigField("String", "APP_URL", "\"https://tuanphong3108.github.io/music-player/index.html?android=true&md1=true\"")
            manifestPlaceholders["appLabel"] = "Media Player MD1"
            manifestPlaceholders["appIcon"] = "@mipmap/ic_launcher_md1"
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}
dependencies { implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.core:core:1.13.1")
    implementation("androidx.media3:media3-exoplayer:1.4.1")
    implementation("com.google.android.gms:play-services-cast-framework:21.5.0")
    implementation("androidx.mediarouter:mediarouter:1.7.0") }

val copyMusicNoteRes by tasks.registering(Copy::class) {
    // MD1 dùng music_note.png (hồng), bản thường dùng music_note_md3e.png; chọn lúc chạy theo BuildConfig.FLAVOR
    from(rootProject.file("../music_note.png")) { rename { "ic_music_note_md1.png" } }
    from(rootProject.file("../music_note_md3e.png")) { rename { "ic_music_note_std.png" } }
    into(layout.projectDirectory.dir("src/main/res/drawable-nodpi"))
}
tasks.named("preBuild") { dependsOn(copyMusicNoteRes) }
