# Cori no celular · 31 de dezembro de 2026

> Esta é a primeira etapa da revisão. [Acesso e aparência](acesso-aparencia.md) registra a versão seguinte com a migração 0018, os novos temas e os testes atualizados.

## Quem controla cada alteração

Só a psicóloga pode criar, alterar e cancelar horários. O paciente responde à proposta pelo aviso ou pela próxima consulta. **Recusar mantém o horário reservado** e interrompe os lembretes pendentes. A profissional confere a mensagem em particular e decide se libera o horário ou oferece outro. Uma nova proposta exige outra resposta.

Em **Consultas → Anteriores → Justificar falta**, o titular escreve, revisa e envia uma justificativa por ocorrência após o fim da consulta elegível. Isso não altera a presença nem o pagamento. A mensagem é compartilhada com a psicóloga. O diário permanece separado. O texto da resposta não vai para notificações ou para a linha do tempo geral. Essa proteção é de acesso e minimização, sem promessa de criptografia de ponta a ponta para mensagens compartilhadas.

| Paciente | Psicóloga |
|---|---|
| ![Revisão](revisao/recusa.png) | ![Decisão da profissional](revisao/recusa-profissional.png) |
| ![Justificar](revisao/justificativa.png) | ![Mensagem recebida](revisao/falta.png) |

## O que mudou

- **Início e Agenda** abrem o mesmo painel de consulta. Confirmar, reagendar e cancelar mantêm o contexto da lista. A interface aplica a resposta aceita e atualiza as outras sessões pelo canal em tempo real. Operações usam a versão da consulta e chaves de idempotência. Uma versão antiga exige releitura.
- **Consultas, Confirmadas e Pendentes** filtram o dia. As legendas rotativas têm ordem independente, só uma muda por vez. Foco, movimento reduzido, ocultação de nomes e painel fora da tela pausam a rotação.
- **Pacientes** oferece busca, próximo horário e dados de contato protegidos até a abertura. O [histórico do paciente](revisao/trajetoria.png) agrupa os eventos por dia. O histórico da consulta restringe os eventos à ocorrência. Expandir uma linha revela informações administrativas.
- **Financeiro** organiza lançamentos por mês e calcula os totais após os filtros. Há edição de pagamento no próprio contexto, opção de ocultar valores e atualização da segunda sessão. A interface não oferece CSV. O contrato financeiro legado permanece na API.
- **Paisagens** usam as imagens gregas locais e máscaras que se dissolvem sobre a paleta escolhida. A tela inicial usa três originais verticais no celular e três novas paisagens horizontais em tela ampla. O menu recebe dez cenas verticais próprias de 1.024 × 1.536 px, geradas com ImageGen. Cada reabertura no mesmo uso do aplicativo avança para a próxima cena. As áreas internas abrem em cenas distintas e compartilham 30 panorâmicas. A próxima foto é decodificada antes da troca de seis segundos. Páginas ocultas, movimento reduzido e cores forçadas recebem tratamento próprio. Nenhuma permissão de sensor é solicitada.
- **Controles e transições** usam os mesmos tokens de foco, tamanho e movimento. Os 57 usos diretos de Ionicons foram substituídos. Há 91 nomes semânticos e 89 vetores adaptados de [AnimateIcons](../front-end/public/licenses/animateicons.txt). Web e React Native têm renderizadores próprios. O logotipo e as ilustrações da Cori foram preservados.

## Medidas e interações

Em 390 × 844, os títulos começavam entre 72 e 269,8 px na revisão intermediária. Nas 18 telas aferidas, passaram a começar a 82 px, antes de somar a área segura do aparelho. As [medições](revisao/medidas.json) reúnem 139 combinações com dimensões, fonte e alinhamento. A mesma [barra](../front-end/src/features/office/Navigation.web.tsx) oferece cinco destinos e o guia nos dois perfis. O diário é um atalho privado do paciente. A sincronização continua sem expor o estado da conexão.

- A barra inferior e os seletores usam um recuo de 6 px, contando a borda. As 117 medições de molduras visíveis deram 6 px em cada lado. A área segura do aparelho fica de fora. Os [botões](../front-end/src/features/office/office.css) de recusar e confirmar ficaram com 175 × 48 px no celular de 390 px. Com texto de 21 px os dois cresceram para 74,6 px de altura. Os grupos de consulta, triagem e diário usam a mesma grade.
- As [ações](../front-end/src/features/office/ActionDock.web.tsx) ficam acima da barra. O conteúdo rola até a borda da navegação. O espaço para revelar o último item fica no fim da rolagem. Acima de 850 px, uma linha de altura automática impede que os botões cubram o calendário.
- [A entrada em cascata](../front-end/src/features/office/Cascade.web.ts) combina deslocamento e escala em até 14 grupos visíveis. A saída segue a ordem inversa. A matriz verifica deslocamento em tempos diferentes, saída de vários grupos, cancelamento e preferência por movimento reduzido.
- O menu reúne atalhos em uma coluna diretamente sobre a paisagem. Dois exemplos de abertura aparecem abaixo.

| Primeira paisagem | Segunda paisagem |
|---|---|
| <img src="revisao/menu-1.png" width="260" alt="Menu em Santorini" /> | <img src="revisao/menu-2.png" width="260" alt="Outra abertura do menu" /> |

Outras aberturas do menu · [Cena 3](revisao/menu-3.png) · [Cena 4](revisao/menu-4.png) · [Cena 5](revisao/menu-5.png) · [Cena 6](revisao/menu-6.png) · [Cena 7](revisao/menu-7.png) · [Cena 8](revisao/menu-8.png) · [Cena 9](revisao/menu-9.png) · [Cena 10](revisao/menu-10.png)

![Visão geral em 1440 × 900 com a imagem horizontal](revisao/desktop.png)

A conferência complementar do [menu escuro](revisao/menu-escuro.png) percorreu as dez cenas em 320 × 568 e 390 × 844. Os links mediram pelo menos 44 px de altura e o menu não apresentou rolagem lateral. A transição da décima cena voltou à primeira. Em 1440 × 900, a rotação percorreu os três arquivos horizontais.

## Paisagens na nova revisão

| Profissional | Paciente |
|---|---|
| ![Pagamentos](revisao/vista-ledger.png) | ![Próxima proposta](revisao/vista-welcome.png) |
| ![Horários](revisao/vista-hours.png) | ![Consultas](revisao/vista-visits.png) |
| ![Contatos](revisao/pacientes.png) | ![Avisos](revisao/vista-notices.png) |

## Antes e depois

Capturas de páginas reais renderizadas pelo Chromium com dados de teste. Os roteiros não são idênticos em todas as datas e lançamentos. O antes corresponde à base de desenvolvimento `b3b2cfc`. A versão anterior ainda oferecia reservas pelo paciente e exportação no financeiro. O aplicativo publicado anteriormente em homologação não foi usado como alvo de teste.

| Área | Antes | Depois |
|---|---|---|
| Início e indicadores | <img src="revisao/before-0.png" width="230" alt="Antes, Início e indicadores"/> | <img src="revisao/final-0.png" width="230" alt="Depois, Início e indicadores"/> |
| Ações da consulta e calendário | <img src="revisao/before-1.png" width="230" alt="Antes, Ações da consulta e calendário"/> | <img src="revisao/final-1.png" width="230" alt="Depois, Ações da consulta e calendário"/> |
| Contatos | <img src="revisao/before-2.png" width="230" alt="Antes, Contatos"/> | <img src="revisao/final-2.png" width="230" alt="Depois, Contatos"/> |
| Financeiro | <img src="revisao/before-3.png" width="230" alt="Antes, Financeiro"/> | <img src="revisao/final-3.png" width="230" alt="Depois, Financeiro"/> |
| Portal do paciente | <img src="revisao/before-4.png" width="230" alt="Antes, Portal do paciente"/> | <img src="revisao/final-4.png" width="230" alt="Depois, Portal do paciente"/> |
| Ferramentas | <img src="revisao/before-5.png" width="230" alt="Antes, Ferramentas"/> | <img src="revisao/final-5.png" width="230" alt="Depois, Ferramentas"/> |

## Como foi revisado

Quatro frentes trabalharam em paralelo, contando a integração. Houve revisão cruzada da experiência profissional e do paciente após as primeiras capturas. Os testes encontraram dois links da Agenda ativos com o menu aberto, nomes indistinguíveis, botão quebrado em 320 px, recorte no filtro financeiro e extrapolação da margem por uma paisagem. Os ajustes incluem contexto inerte atrás do menu, painel opaco, pausa da animação, nomes curtos distintos, filtro em largura inteira, símbolos de estado e fuso em linha dedicada. O tamanho e o foco dos controles foram revistos em telas estreitas.

## Verificações reproduzíveis

Os roteiros exigem ambiente local preparado, Docker, Chromium e dependências declaradas. Usam PostgreSQL e Redis descartáveis, serviços em loopback, dados sintéticos e nenhum envio externo. Não executar os ensaios sobre dados reais.

| Verificação | Resultado no ambiente isolado |
|---|---|
| `scripts/isolated test` | 169 testes passaram. Um aviso de depreciação de Starlette e AnyIO |
| Ruff e mypy | Passaram nos arquivos de backend verificados |
| `npm --prefix front-end run typecheck`, lint e `npm --prefix front-end test -- --runInBand` | TypeScript e ESLint passaram. 131 testes em 39 suítes |
| `scripts/isolated pwa` | Build de produção, 11 roteiros, incluindo animação, triagem, diário, atalhos, agenda, modo offline e recuperação. [Como reproduzir](../front-end/e2e/README.md) |
| [Matriz visual](../front-end/e2e/matrix.py) | 84 capturas das duas telas iniciais. Mata, Íris e Caju em claro e escuro, 360 × 800, 390 × 844, 430 × 932, 768 × 1024, 1366 × 768, 1440 × 900 e 1920 × 1080. Também 320 px, altura reduzida, falha 503, 160 contatos, pesquisa sem resultados, nomes extensos, teclado, toque repetido e interrupção de animação |
| [Consultório](../front-end/e2e/office.py) e [três sessões](../front-end/e2e/paired.py) | Confirmação, reagendamento e cancelamento em ambas as telas. Recusa, observação, justificativa, aviso, confirmação e cancelamento refletidos entre perfis. Segundo paciente sem alteração. Pagamento atualizado na segunda sessão profissional |
| `scripts/cross-instance`, modos `legacy`, `failure`, `reconnect` e `restart` | Duas APIs. 24 de 24 conexões reconciliadas sem erro, p95 de reconexão com leitura em 193,66 ms. Reinício com 66,018 s fora do ar e recuperação única. Falhas controladas e retorno de saúde |
| `scripts/rust-check` e `CORI_REQUIRE_PREFLIGHT=1 scripts/isolated migration` | Cinco testes Rust, formatação e Clippy. Cópia restaurada, proteção contra perda e isolamento verificados. O seed repetido resultou em oito consultas |
| Clientes de referência | Contratos HTTP, esquemas, WebSocket, projetos, análise sintática Swift e tipos da agenda. Sem alegar execução em iOS ou Android |

## Desempenho

Cinco contextos novos por versão no Chromium 156.0.8078.79 em Linux, 390 × 844, movimento reduzido, endereço local, entrada até a senha. [Amostras iniciais](revisao/before-perf.txt) e [amostras finais](revisao/final-perf.txt) de `scripts/measure-pwa`. Gzip calculado por arquivo, sem inferir transferência efetiva. Eventos acima do limiar de 16 ms são uma aproximação de laboratório. Não há medição de INP de campo ou garantia de 60 FPS.

| Medida | Antes | Depois |
|---|---:|---:|
| JavaScript e CSS, bytes | 2.310.409 | 1.857.238 |
| JavaScript e CSS em gzip, bytes | 646.644 | 513.189 |
| JavaScript principal, bytes | 2.228.741 | 1.756.973 |
| JavaScript principal em gzip, bytes | 619.820 | 480.671 |
| LCP mediano, ms | 444 | 400 |
| Deslocamentos acumulados sem interação | 0 | 0 |
| Maior evento por sessão, mediana em ms | 40 | 32 |
| Fontes exportadas | 27 arquivos, 5.173.232 bytes | Lora Regular, 133.888 bytes |

Os bytes de JavaScript e CSS comprimidos caíram 20,6%. O custo das imagens depende da navegação. Não há download simultâneo das 30 paisagens pela aplicação. A medição local de tempo varia com a carga da máquina.

## Dados e implantação

O módulo de Atividades foi retirado das telas, contratos ativos, tarefas, alertas e permissões próprias. [0016](../backend/alembic/versions/) preserva formulários e eventos históricos e bloqueia a remoção de estruturas com dados sem autorização específica e cópia recuperável. O [ensaio](../scripts/rehearse) restaurou 20 tabelas antes do corte e conferiu as 18 restantes. A revisão 0017 conserva confirmações e protege as respostas da consulta. A reversão com perda de mensagens foi recusada. Permanecem referências em migrações históricas, validações de retirada e documentos de auditoria.

A versão precisa da API, do banco em 0017 e da PWA compatíveis. Nenhum deploy, merge automático, alteração em banco real, convite, credencial real ou concessão de acesso foi realizado nesta revisão. O diretório de testes usa segredos descartáveis. Ainda faltam aparelhos físicos, teclado real, entalhes, leitores de tela, instalação e notificações reais. WebKit não estava instalado na nuvem. A inspeção de alturas reduzidas é uma simulação.

## Referências e escolhas

Superpowers foi usado para dividir tarefas independentes e conferir o resultado antes da entrega. Context7 foi consultado para React, Playwright e SQLAlchemy. Foram revistos os repositórios e metadados abaixo, com seleção pelo custo de execução e compatibilidade com Expo. O código incorporado de terceiros nesta revisão visual é o recorte licenciado de AnimateIcons. Nenhum pacote novo foi instalado.

| Repositório e revisão | Licença consultada | Decisão |
|---|---|---|
| [magicuidesign/magicui](https://github.com/magicuidesign/magicui/tree/09eb415382a431f5e635fa4973e9dd060cb898d0) | MIT | Número com mudança pontual. Um temporizador por grupo substitui contadores contínuos. |
| [Avijit07x/animateicons](https://github.com/Avijit07x/animateicons/tree/06faab6a218c9d730862528989834a9e2cb867b4) | MIT | Fonte dos 89 vetores. Adaptados apenas os traçados e movimentos usados. Atribuição incluída. |
| [ibelick/motion-primitives](https://github.com/ibelick/motion-primitives/tree/120f64f6ca60348e251f929e9c81f11ccbe45eda) | MIT no README, arquivo não confirmado | Alternância de texto com saída. Adotado o princípio de uma legenda por vez, sem copiar componentes. |
| [imskyleen/animate-ui](https://github.com/imskyleen/animate-ui/tree/43ac1f4d356eb0c2fd162a45d0b4e735a948a5fb) | MIT + Commons Clause | Estados de botões e foco. Sem redistribuição do catálogo. |
| [DavidHDev/react-bits](https://github.com/DavidHDev/react-bits/tree/9dccc7e0f435e05c78c1464bce375cd37281b7d1) | MIT + Commons Clause | Exemplos de efeitos. Evitados fundos renderizados continuamente e componentes externos. |
| [motiondivision/motion](https://github.com/motiondivision/motion/tree/50300ac431f071ce3cc063a16f4712bcbac0e99f) | MIT | Referência de presença. API Web Animations e CSS cobrem o caso sem carregar outro motor. |
| [barvian/number-flow](https://github.com/barvian/number-flow/tree/857e194f4d49a1818e0fe68748ebe8860473c58a) | MIT | Valor legível durante a troca. O contador só se anima ao mudar de fato. |
| [formkit/auto-animate](https://github.com/formkit/auto-animate/tree/cdaef5660220f562770f84fec6733a13b97438e8) | MIT | Expansão localizada em vez de observar todas as mutações da aplicação. |
| [radix-ui/primitives](https://github.com/radix-ui/primitives/tree/c86dc05ec93f24ef1a1475d551124abd7335365a) | MIT | Foco e Escape. A PWA usa dialog modal nativo com devolução de foco. |
| [emilkowalski/vaul](https://github.com/emilkowalski/vaul/tree/3e97aac6a38e4481bade71d7233ed6002e80f9b0) | MIT | Painel inferior para o polegar. Não foi incorporado o pacote marcado como sem manutenção. |
| [floating-ui/floating-ui](https://github.com/floating-ui/floating-ui/tree/c29be70c675ed4f3ebed85c60499bee3c9a28bd5) | MIT | Reposicionamento. Menus em linha evitam cálculos globais durante o scroll. |
| [adobe/react-spectrum](https://github.com/adobe/react-spectrum/tree/5b5b089cd856dbf76a2b893fb75a588fb381838c) | Apache 2.0 | Navegação acessível. Revisados exemplos de DatePicker e agrupamento de controles. |
| [pacocoursey/cmdk](https://github.com/pacocoursey/cmdk/tree/dd2250ed608443e8f32bafc5fa2d1d07a3746aa3) | MIT | Filtro textual direto dispensa uma paleta de comandos no celular. |
| [gpbl/react-day-picker](https://github.com/gpbl/react-day-picker/tree/02f601e4aa13f76000761d24f6c677ed0577470f) | MIT | Grade e estado selecionado. Mantidos cálculo de datas, fuso e grade existentes. |
| [TanStack/table](https://github.com/TanStack/table/tree/fd32d8eaf8140fc2c1eba45fa923d50c171a0cf4) | MIT | Agrupamento e filtros do livro financeiro. Linhas compactas evitam tabela horizontal. |
| [TanStack/virtual](https://github.com/TanStack/virtual/tree/489ff476f3e58a63fffdaec16b23baa39ea43b78) | MIT | Paginação incremental no diretório. A lista de 160 contatos não exigiu virtualizador novo. |
| [software-mansion/react-native-reanimated](https://github.com/software-mansion/react-native-reanimated/tree/7aa72b34baea1157303601b421617f6263dfd87f) | MIT | Compatibilidade Expo. Motor já disponível no projeto. A PWA usa animações do navegador. |
| [gorhom/react-native-bottom-sheet](https://github.com/gorhom/react-native-bottom-sheet/tree/9bfbeb521b90d525791a3400a68eec523ad7e444) | MIT | Painéis de ação contextual sem disputar arrasto e rolagem com o navegador. |
| [Shopify/flash-list](https://github.com/Shopify/flash-list/tree/527d7678190f4f0137f14383ff560efa7fccc9fb) | MIT | Controles semânticos compatíveis com Expo, sem adicionar NativeWind. |
| [founded-labs/react-native-reusables](https://github.com/founded-labs/react-native-reusables/tree/7df9e76c65c6f866a0865aa2697635c162d3484f) | MIT | Biblioteca já declarada no projeto. Nenhuma nova lista nativa na PWA. |

Também foram examinados os exemplos em código de diálogo e calendário do shadcn/ui, data do React Spectrum, contador da Magic UI e as referências Origin UI e Kibo. Os nove sites complementares responderam 403 pelo proxy. Não foi possível observar todas as demonstrações externas ao vivo. A inspeção visual e as gravações referem-se ao próprio Cori.

## Versionamento

O checkout de desenvolvimento mais completo estava em `b3b2cfcd60d56ed14f0c447efd34c0fbb7b1ab19`. A referência de main era `5b445c5`. O trabalho local preserva o histórico completo. Para a [branch de revisão](https://github.com/peamericoo/Cori/tree/codex/cori-experience-refinement) foi usada a linha pública com a mesma base executável, [staging/cori-preview em 93f4506](https://github.com/peamericoo/Cori/commit/93f450666277044c6d1e422d36059c771bf51a5d). Os arquivos de aplicação, testes e migrações são comparados entre as árvores. Os commits de revisão não publicam o histórico privado do ambiente.

- [93c8b36](https://github.com/peamericoo/Cori/commit/93c8b367a3df08d217c5529244f59d76a56835ff) · refactor(api): retire assignments behind an explicit migration safeguard
- [f475c63](https://github.com/peamericoo/Cori/commit/f475c6393d4c3a1371d8eb21953f08f4732c9ac5) · feat(api): reserve scheduling for clinicians and support private appointment responses
- [7befa7f](https://github.com/peamericoo/Cori/commit/7befa7faccca2beaf186c95c67ac912bc95f948b) · feat(ui): adapt AnimateIcons, consolidate motion and trim PWA fonts
- [7c32bd2](https://github.com/peamericoo/Cori/commit/7c32bd2181c146c92a77e6b80d2b9c36c547b450) · refactor(app): retire activities and keep intake, forms and alerts independent
- [12b00a1](https://github.com/peamericoo/Cori/commit/12b00a1e9174fbaf12d3dd8684aa62f77a6c8d1b) · feat(portal): review appointment responses, report absences and follow notices
- [321174c](https://github.com/peamericoo/Cori/commit/321174cf983a7779497a5c75f36254145939ab2c) · feat(office): manage visits in place with live indicators, private history and monthly ledger
- [bb1c12f](https://github.com/peamericoo/Cori/commit/bb1c12f77bbc6bf65b5607d5e6ca2d66a9887ba2) · perf(ui): trim unused vectors and interrupt icon motion when settings change
- [db2f626](https://github.com/peamericoo/Cori/commit/db2f626625957048c614b73fd0fd0c01e6be5957) · test(api): publish isolated database, restore, preflight and realtime regression suites
- [14ccace](https://github.com/peamericoo/Cori/commit/14ccace0d3018819ae3e633b2649106b38d89ac1) · test(pwa): verify consent, touch, flows across three sessions and 84 responsive variants
- [9e65b54](https://github.com/peamericoo/Cori/commit/9e65b54c013cbe69c17d8d8f3b7a5f19195e744e) · fix(mobile): align retained Android and iOS reference clients with response-only contracts
- [6504002](https://github.com/peamericoo/Cori/commit/65040026317301558423001fa699c3bdb83cbb22) · feat(visual): blend local Greek landscapes into professional and patient screens
- [cf2899f](https://github.com/peamericoo/Cori/commit/cf2899f575d130a75c5c7ffce21e8dad38900c19) · feat(pwa): unify both navigation bars, align controls and float actions above the tabs
- [69c64b2](https://github.com/peamericoo/Cori/commit/69c64b2d16db68ccf9ad353dd8a6050c85747d5f) · test(pwa): compare action pairs, title positions and staggered transitions across profiles
- [1484037](https://github.com/peamericoo/Cori/commit/14840378128ceca17bacf0574863f6476e3d2c92) · fix(pwa): equalize frame insets, rotate ten menu portraits and use wide desktop landscapes
