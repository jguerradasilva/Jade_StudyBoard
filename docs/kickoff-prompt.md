# Kickoff prompt — first Claude Code session (Plan mode)

Leia `CLAUDE.md`, `docs/brief.md` inteiro, `docs/prototype/README.md` e as imagens em
`docs/prototype/android/` e `docs/prototype/desktop/`. Não escreva código de produto nesta sessão.

Quero o plano de arranque do MVP 1, nesta ordem, e espere meu ok antes de criar qualquer arquivo:

1. **Riscos de premissa.** Liste o que no brief você considera arriscado ou contraditório, separando
   fato, hipótese e recomendação. Foque nos itens marcados *verificar* (react-native-web no Electron,
   SDK da Anthropic nos dois ambientes, captura de conteúdo escondido e login no Electron e no
   WebView do Android).

2. **Spike (semana 1–2).** Proponha um spike descartável, fora de `packages/` e `apps/`, em
   `spikes/capture-and-draft/`, que prove:
   - captura no Electron (WebContentsView): login manual, texto renderizado incluindo conteúdo
     escondido de cards de virar, imagens do bloco e print;
   - geração de 10 cards de múltipla escolha com saída estruturada, perfil de geração como
     instrução de sistema e prompt caching, validados por um schema Zod;
   - os mesmos passos de captura no WebView do Android, se couber no prazo.
   Diga o critério de sucesso de cada item e como vamos medir.

3. **Esqueleto do monorepo.** Proponha a estrutura com pnpm workspaces (`packages/core`,
   `apps/desktop`, `apps/mobile`), TypeScript strict, lint, Vitest no core, e o CI mínimo no
   GitHub Actions (typecheck, lint, testes, checagem de licenças). Liste as dependências iniciais com
   a licença de cada uma.

4. **ADRs iniciais.** Rascunhe os títulos e o resumo de 001 a 004 listados em `docs/adr/README.md`.

5. **Issues do MVP 1.** Liste as issues na ordem da D19 (spike → core → desktop → Android →
   sincronização e instaladores), cada uma com os requisitos F que cobre, critério de aceite,
   tamanho estimado (P, M, G), o modelo e o esforço recomendados (seção "Modelo e esforço" do
   CLAUDE.md) e se pode rodar em paralelo com outras.

6. **Modelo e esforço desta sessão.** Comece a resposta dizendo se o modelo e o esforço que estou
   usando agora servem para esta sessão de planejamento, e no fim diga com qual modelo e esforço
   devo abrir a próxima sessão (o spike).

Responda em português. Tudo que for para o repositório (código, ADRs, issues) em inglês.
