package com.planb.personal;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;

/** The official APK is downloaded by Android, never bundled or installed by Plan-B. */
final class OperaSetup {
    private final Activity activity;
    private final SharedPreferences prefs;
    private final DownloadManager manager;
    OperaSetup(Activity activity){
        this.activity=activity;
        prefs=activity.getSharedPreferences("opera-setup",Context.MODE_PRIVATE);
        manager=(DownloadManager)activity.getSystemService(Context.DOWNLOAD_SERVICE);
    }
    static String directUrl(){
        String[] abis=Build.SUPPORTED_ABIS;
        return OperaDownloadPolicy.directUrl(abis==null||abis.length==0?null:abis[0],Build.VERSION.SDK_INT);
    }
    static final class Progress {
        final OperaDownloadPolicy.State state;
        final long bytes,total;
        Progress(OperaDownloadPolicy.State state,long bytes,long total){this.state=state;this.bytes=bytes;this.total=total;}
        String description(){
            switch(state){
                case WAITING:return "Download na fila ou aguardando conexão. Consulte Downloads.";
                case RUNNING:return total>0?"Download em andamento: "+Math.min(100,Math.max(0,(int)(100.0*bytes/total)))+"%.":"Download em andamento.";
                case COMPLETE:return "O Android informou que o download terminou. Abra Downloads, localize Opera-oficial-…apk e confirme a instalação no Android. O Plan-B ainda não verificou a instalação.";
                case FAILED:return "O download falhou. Confira conexão e espaço disponível; você pode tentar novamente.";
                case UNKNOWN:return "Não foi possível consultar o download anterior. Confira Downloads ou use o site oficial; nenhum novo download será iniciado automaticamente.";
                default:return "Nenhum download solicitado.";
            }
        }
    }
    Progress progress(){
        try{
            long id=prefs.getLong("downloadId",-1);
            if(id<0)return new Progress(OperaDownloadPolicy.State.NONE,0,0);
            if(manager==null)return new Progress(OperaDownloadPolicy.State.UNKNOWN,0,0);
            try(Cursor c=manager.query(new DownloadManager.Query().setFilterById(id))){
                if(c==null||!c.moveToFirst())return new Progress(OperaDownloadPolicy.State.UNKNOWN,0,0);
                int state=c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long bytes=c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total=c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                OperaDownloadPolicy.State value=state==DownloadManager.STATUS_SUCCESSFUL?OperaDownloadPolicy.State.COMPLETE:
                    state==DownloadManager.STATUS_FAILED?OperaDownloadPolicy.State.FAILED:
                    state==DownloadManager.STATUS_RUNNING?OperaDownloadPolicy.State.RUNNING:
                    state==DownloadManager.STATUS_PENDING||state==DownloadManager.STATUS_PAUSED?OperaDownloadPolicy.State.WAITING:OperaDownloadPolicy.State.UNKNOWN;
                return new Progress(value,bytes,total);
            }
        }catch(RuntimeException e){return new Progress(OperaDownloadPolicy.State.UNKNOWN,0,0);}
    }
    String enqueue(){
        // Called only after explicit approval in the preparation dialog.
        String url=directUrl();
        if(manager==null||url==null||Browser.isOperaDetected(activity))return "Download indisponível para este aparelho. Use o site oficial.";
        if(!OperaDownloadPolicy.canEnqueue(progress().state))return "Já existe uma solicitação anterior. Confira Downloads.";
        try{
            String filename="Opera-oficial-"+System.currentTimeMillis()+".apk";
            DownloadManager.Request request=new DownloadManager.Request(Uri.parse(url))
                .setTitle("Opera oficial")
                .setDescription("Download de download.opera.com solicitado pelo Plan-B")
                .setMimeType("application/vnd.android.package-archive")
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(false)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,filename);
            long id=manager.enqueue(request);
            if(!prefs.edit().putLong("downloadId",id).putString("filename",filename).commit()){
                // Only cancel this newly created request if it cannot be tracked.
                manager.remove(id);return "Não foi possível registrar o download. Tente pelo site oficial.";
            }
            return "Download solicitado ao Android. Aguarde a notificação. A instalação exige sua confirmação.";
        }catch(RuntimeException e){return "Não foi possível iniciar o download. Confira espaço, conexão e Downloads ou use o site oficial.";}
    }
    boolean openDownloads(){
        try{activity.startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));return true;}
        catch(RuntimeException e){return false;}
    }
    boolean openOfficialPage(){
        try{
            Intent view=new Intent(Intent.ACTION_VIEW,Uri.parse(OperaDownloadPolicy.OFFICIAL_PAGE)).addCategory(Intent.CATEGORY_BROWSABLE);
            // The user explicitly chooses the browser for the official site; no app is auto-selected.
            activity.startActivity(Intent.createChooser(view,"Abrir site oficial do Opera"));return true;
        }catch(RuntimeException e){return false;}
    }
}
