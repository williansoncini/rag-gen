# Security Policy

## Supported setup

Este projeto foi desenhado para execucao self-hosted. A seguranca final depende da forma como voce publica a stack, protege segredos e expõe endpoints.

## Reportando vulnerabilidades

Se voce encontrar uma vulnerabilidade, prefira nao abrir uma issue publica com detalhes exploraveis.

Envie um relato privado ao mantenedor contendo:

1. Descricao do problema.
2. Impacto esperado.
3. Passos para reproduzir.
4. Versao, commit ou contexto de deploy.
5. Sugestao de mitigacao, se houver.

## Boas praticas para deploy

1. Nunca publique `.env` real nem credenciais gravadas manualmente.
2. Defina `SETTINGS_ENCRYPTION_KEY` forte antes de salvar chaves pela interface.
3. Restrinja o acesso ao backend e aos endpoints publicos por rede, proxy e observabilidade adequados.
4. Revise CORS, rate limiting e rotacao de `public_api_key` antes de abrir a API para terceiros.
5. Mantenha imagens, dependencias e o host atualizados.

## Escopo conhecido

- O projeto ainda nao inclui auth multiusuario completa.
- O endpoint publico por projeto deve ser tratado como credencial sensivel.
- O uso de modelos externos depende das politicas de seguranca dos respectivos provedores.