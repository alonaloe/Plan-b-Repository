package com.planb.personal;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.provider.Settings;
import android.widget.Toast;

/** Reversible Android home selection. No elevated privileges, background services or changes to the default on our own. */
final class HomeMode {
    private HomeMode(){}
    static boolean isSelected(Activity a){
        try{
            Intent home=new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
            ResolveInfo r=a.getPackageManager().resolveActivity(home,PackageManager.MATCH_DEFAULT_ONLY);
            return r!=null&&r.activityInfo!=null&&a.getPackageName().equals(r.activityInfo.packageName)
                &&SystemHomeActivity.class.getName().equals(r.activityInfo.name);
        }catch(RuntimeException e){return false;}
    }
    static void choose(Activity a){
        String message="O Plan-B pode ser a tela inicial do Android. Escolha Plan-B nas configurações do aparelho para ativar; para voltar, escolha o launcher anterior. Seus apps, chamadas, arquivos e sistema Android permanecem. Nenhum aplicativo será removido ou desativado.";
        new AlertDialog.Builder(a).setTitle("Escolher tela inicial").setMessage(message)
            .setNegativeButton("Cancelar",null).setPositiveButton("Abrir configurações",(d,w)->openSettings(a)).show();
    }
    private static void openSettings(Activity a){
        try{a.startActivity(new Intent(Settings.ACTION_HOME_SETTINGS));}
        catch(RuntimeException unavailable){
            try{a.startActivity(new Intent(Settings.ACTION_SETTINGS));}
            catch(RuntimeException e){Toast.makeText(a,"Abra Configurações > Apps > Apps padrão > App de início.",Toast.LENGTH_LONG).show();}
        }
    }
    static void openRecovery(Activity a){
        // Native page in the current Plan-B task: Back returns to the original panel.
        a.startActivity(new Intent(a,ReleaseControlActivity.class));
    }
}
