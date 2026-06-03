## Resumo

Descreva o objetivo da mudanca e o fluxo principal afetado.

## Validacao

- [ ] Rodei as validacoes focadas nos arquivos alterados.
- [ ] Se mexi no backend, rodei `python3 -m compileall backend/app` e/ou `pytest backend/tests -q`.
- [ ] Se mexi no frontend, rodei `npm run typecheck`, `npm run test:run`, `npm run lint` e, quando relevante, `npm run build`.
- [ ] Se mexi em Compose ou setup, rodei `docker compose config`.
- [ ] Se mexi em retrieval, validei pelo menos uma pergunta real e revisei o debug do playground.

## Checklist de qualidade

- [ ] Mantive a mudanca focada e sem misturar refactor desnecessario.
- [ ] Atualizei README, exemplos ou docs quando o comportamento mudou.
- [ ] Verifiquei compatibilidade de API/payload quando a mudanca afeta integracoes.
- [ ] Nao inclui segredos, chaves de API reais ou dados sensiveis.

## Observacoes

Inclua riscos residuais, follow-ups e pontos que merecem revisao adicional.