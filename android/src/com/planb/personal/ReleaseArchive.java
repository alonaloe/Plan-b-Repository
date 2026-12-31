package com.planb.personal;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import java.io.File;
import java.security.MessageDigest;

/** Check archive identity in addition to the signed digest. Rotation is not automatic. */
final class ReleaseArchive {
    private ReleaseArchive(){}
    private static long version(PackageInfo info){return Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;}
    private static Signature[] signers(PackageInfo info){
        if(Build.VERSION.SDK_INT>=28)return info.signingInfo==null?null:info.signingInfo.getApkContentsSigners();
        return info.signatures;
    }
    static boolean compatible(PackageManager manager,String packageName,File apk,long expectedVersion)throws Exception{
        int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
        PackageInfo installed=manager.getPackageInfo(packageName,flags);
        PackageInfo archive=manager.getPackageArchiveInfo(apk.getAbsolutePath(),flags);
        if(archive==null||!packageName.equals(archive.packageName)||version(archive)!=expectedVersion)return false;
        Signature[] a=signers(installed),b=signers(archive);
        // Plan-B has one signing identity; fail closed if missing or unexpected.
        return a!=null&&b!=null&&a.length==1&&b.length==1&&MessageDigest.isEqual(a[0].toByteArray(),b[0].toByteArray());
    }
}
