package com.planb.personal;

import android.content.*;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

/** Read-only, narrowly scoped URI grant for the Android system installer. */
public final class ReleaseFileProvider extends ContentProvider {
    static final String AUTHORITY="com.planb.personal.release";
    static File directory(Context c)throws IOException{
        File d=new File(c.getCacheDir(),"release-install");
        if(!d.isDirectory()&&!d.mkdirs())throw new IOException("release cache");
        return d;
    }
    static Uri uri(File apk){return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(apk.getName()).build();}
    static boolean validName(String s){return s!=null&&s.matches("planb-release-[0-9]+\\.apk");}
    private File resolve(Uri uri)throws FileNotFoundException{
        try{
            if(!"content".equals(uri.getScheme())||!AUTHORITY.equals(uri.getAuthority())||uri.getPathSegments().size()!=1||uri.getQuery()!=null||uri.getFragment()!=null)throw new IOException();
            String name=uri.getLastPathSegment();if(!validName(name))throw new IOException();
            File dir=directory(getContext()).getCanonicalFile(),file=new File(dir,name);
            if(!file.getCanonicalFile().equals(file)||!file.isFile())throw new IOException();
            return file;
        }catch(IOException e){throw new FileNotFoundException("Invalid release file");}
    }
    static void cleanOld(Context c){
        try{File[] files=directory(c).listFiles();if(files!=null)for(File f:files)
            if(validName(f.getName())&&f.lastModified()<System.currentTimeMillis()-86400000L)f.delete();
        }catch(IOException ignored){}
    }
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){try{resolve(uri);return "application/vnd.android.package-archive";}catch(FileNotFoundException e){return null;}}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        if(!"r".equals(mode))throw new FileNotFoundException("Read only");
        return ParcelFileDescriptor.open(resolve(uri),ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order){
        try{
            File f=resolve(uri);
            String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;
            MatrixCursor c=new MatrixCursor(columns);Object[] values=new Object[columns.length];
            for(int i=0;i<columns.length;i++)if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))values[i]=f.getName();else if(OpenableColumns.SIZE.equals(columns[i]))values[i]=f.length();
            c.addRow(values);return c;
        }catch(FileNotFoundException e){return null;}
    }
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] a){throw new UnsupportedOperationException();}
    @Override public int delete(Uri u,String s,String[] a){throw new UnsupportedOperationException();}
}
