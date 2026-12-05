# Adriano Paulo Barbearia — aplicativo Android (Google Play)

Este diretório configura a conversão do PWA para um aplicativo Android **Trusted Web Activity (TWA)** por meio do Bubblewrap.

## O que já está configurado

- Nome: Adriano Paulo Barbearia
- Pacote reservado no projeto: `br.com.adrianopaulo.barbearia`
- Origem: `https://equipezero-web.github.io`
- Página inicial: `/Adriano-Paulo-Barbearia/index.html`
- Ícone do aplicativo: `icon-maskable-512.png` (arquivo publicado pelo site)
- Sem coleta de permissões Android adicionais neste protótipo
- API alvo: **Android 16 / API 36** (conferida pelo fluxo de compilação)
- 2FA, login, agendamentos e Supabase permanecem no site — não há cópia de senhas no aplicativo

## Gerar APK de teste pelo GitHub

1. Abra o repositório → **Actions** → **Android / TWA - APK para testes**.
2. Selecione **Run workflow** se precisar gerar o APK manualmente. O envio deste diretório também ativa a rotina.
3. Abra a execução concluída → **Artifacts** → `Adriano-Paulo-Barbearia-APK-Teste`.
4. O arquivo baixado contém um **APK DEBUG**, destinado exclusivamente a testar o app em Android. Ele **não** é um AAB de produção e não deve ser enviado à Play Store.

A criação da rotina no GitHub não garante que a primeira compilação esteja correta; é preciso conferir o resultado do GitHub Actions e testar num aparelho real.

## Criar o pacote de publicação AAB

O Google Play exige **Android App Bundle (.aab)** assinado com uma chave de upload estável e protegida. **Não** coloque arquivos `.keystore`, senhas, chaves do Google, service-role do Supabase ou tokens neste repositório.

Após definir a conta Google Play, registre e guarde a chave de upload em local seguro. Gere o projeto com **Bubblewrap CLI 1.28.1**, versão usada na rotina, ou uma versão posterior que mantenha **targetSdk 36 ou superior**:

```bash
npm install --global @bubblewrap/cli@1.28.1
bubblewrap update --skipVersionUpgrade --manifest="./twa-manifest.json"
bubblewrap build
```

O fluxo de build solicitará a chave de assinatura. Configure a chave fora do repositório, preferencialmente num ambiente de compilação seguro. Mantenha um backup: **a conta de desenvolvedor deverá conservar o acesso à assinatura de upload**.

## Vínculo confiável ao domínio (etapa necessária)

TWA precisa de `assetlinks.json` em:

`https://equipezero-web.github.io/.well-known/assetlinks.json`

**Atenção:** esse arquivo fica na raiz do DOMÍNIO, **não** no caminho do projeto `/Adriano-Paulo-Barbearia/.well-known/`.

O repositório especial `equipezero-web/equipezero-web.github.io` não estava disponível na inspeção inicial. Para a publicação como TWA verificada, é necessário criar/habilitar a hospedagem da raiz ou migrar o site para domínio próprio que controlamos.

Use `assetlinks.template.json` apenas como modelo. Preencha a impressão digital **SHA-256 do certificado de assinatura do aplicativo fornecido pelo Google Play App Signing**, além da chave de testes se quiser testar a experiência de tela cheia antes da loja. A configuração exige publicar o JSON correto no domínio e comprovar sua disponibilidade por HTTPS.

Sem essa vinculação, o Android pode abrir o site como uma guia personalizada do navegador, com barra de endereço, em vez da TWA em tela cheia.

## Obrigações antes da Google Play

- Ter conta e perfil de desenvolvedor no **Google Play Console**.
- Validar se `br.com.adrianopaulo.barbearia` está disponível e se será o identificador definitivo. **Não pode ser trocado depois que o app for publicado.**
- Corrigir e validar o login/CAPTCHA em celulares reais, incluindo o acesso ADM com 2FA.
- Publicar **política de privacidade** real e preencher as informações de **Segurança dos dados**.
- Implantar solicitação de **exclusão da conta e dos dados**, acessível dentro e fora do aplicativo. O Supabase Auth é compartilhado com outra aplicação; não exclua automaticamente `auth.users` sem analisar o vínculo. 
- Preparar ícone de loja 512×512, imagem promocional 1024×500, capturas de tela reais, título, descrição, classificações e contatos de suporte.
- Preparar a verificação `assetlinks.json` com certificado da Play App Signing.
- Testar cadastro, agendamento, notificações se implementadas, retorno do aplicativo, internet instável, sessão expirada e aparelho Android 16.
- Se for conta pessoal nova (depois de 13/11/2023), conferir requisito de teste fechado por 12 participantes durante 14 dias.
- Enviar o AAB assinado e concluir análise do Google.

Referências oficiais:
- https://developer.chrome.com/docs/android/trusted-web-activity/quick-start
- https://developer.android.com/google/play/requirements/target-sdk
- https://support.google.com/googleplay/android-developer/answer/14151465
- https://support.google.com/googleplay/android-developer/answer/10144311
