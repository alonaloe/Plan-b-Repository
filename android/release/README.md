# Canal Android do Plan-B

O aplicativo consulta latest.manifest (RSA SHA-256), depois baixa o APK com o nome versionado indicado pelo manifesto, deste mesmo diretório. Publicar somente o APK final assinado com o certificado original, depois de validar a compilação, a assinatura, o pacote, a versão e o SHA-256. Atualizar latest.manifest e o APK no mesmo commit atômico. Não publicar chaves de assinatura, senhas, perfis, conversas ou backups.

O aplicativo verifica tamanho, digest, pacote, versão e certificado antes de abrir o instalador do Android. O usuário confirma a instalação; o APK nunca é executado por este canal sem essa confirmação. Não publicar artefatos de CI sem assinatura.
