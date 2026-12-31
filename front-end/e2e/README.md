# Ensaios da PWA

Os roteiros usam uma base descartável, Chromium local e dados sintéticos. Os provedores externos precisam estar desligados. Nunca usar estes roteiros em produção ou com pacientes reais.

## Execução integrada

A partir da raiz do repositório, com as dependências já disponíveis, use o [script isolado](../../scripts/isolated). Ele usa PostgreSQL e Redis em contêineres locais, recria o esquema, semeia a base, serve a exportação da PWA e a API em loopback e encerra os serviços ao terminar. As portas 8090 e 8100 precisam estar livres. O código de teste lê o segredo efêmero da variável de ambiente `CORI_SEED_PASSWORD`. Seu valor não deve ir para logs.

```sh
npm --prefix front-end run lint
npm --prefix front-end run typecheck
npm --prefix front-end test -- --runInBand
CORI_WEB_EVIDENCE=/tmp/cori-e2e bash scripts/isolated pwa access
CORI_WEB_EVIDENCE=/tmp/cori-e2e bash scripts/isolated pwa
```

O ambiente de verificação profissional usou Node 22.24.0, npm 11.19.1, Python 3.12.14, Playwright 1.62.0 e Chromium 156.0.8078.79 em Linux. O teste do Jest que simula navegação usa o renderizador de testes de React e não mede desempenho em aparelhos.

O [ensaio de entrada](access.py) usa localhost para o domínio de WebAuthn e um autenticador virtual descartado ao fechar o navegador. Executar separadamente porque a bateria normal usa o endereço IP. Valida a entrada sem senha após recarga, a revogação, a transição dos dois perfis e a continuidade dos dez desenhos nos dois eixos. Com `CORI_MOTION_CAPTURE=1`, a gravação começa após a validação da senha.

## Sequência e efeitos

1. [Geometria](headings.py) mede a marca, títulos, barras, acionamento pelo centro e pares de botões em tamanho normal e ampliado. [Matriz](matrix.py) testa duas áreas e as seis combinações de aparência em sete tamanhos. Exercita foco, Escape, toques repetidos, interrupção, movimento reduzido, falha 503 e nova tentativa com 160 contatos fictícios. Para gravar o trecho de interação, defina `CORI_MOTION_CAPTURE=1`. As capturas começam na área autenticada e não incluem a entrada. A execução separada usa `scripts/isolated pwa matrix`.
2. [Diário](journal.py) e [abertura](entrance.py) conferem a privacidade da prévia, os controles, as paisagens e a animação.
3. [Consultório](office.py) cadastra o consultório de teste, define horários, cria cadastro, agenda e administra consultas em ambas as telas. Confirma a atualização de pagamentos em uma segunda sessão. [Instalação e offline](pwa.py) valida o manifesto, o service worker e a recuperação em Chromium. [Navegação](mobile_refresh.py) segura uma resposta da agenda, mede células dos meses, filtra indicadores e abre um convite sintético de triagem sem compartilhar o link.
4. [Códigos](legacy_codes.py) usa respostas interceptadas. [Triagem](intake.py) usa a API de teste em loopback e verifica o fluxo via fragmento e cabeçalho.
5. [Paciente](patient.py) confere o guia, som, tema, privacidade, reconexão e justificativa. [Três sessões](paired.py) verificam a resposta, a consulta no detalhe da profissional, uma nova proposta, leitura do aviso, confirmação, mensagem e cancelamento. O segundo paciente serve de controle. Repita com `scripts/isolated pwa paired`.

O build limpo evita reusar URLs de API do Metro. Os artefatos incluem apenas exemplos sintéticos. A etapa do service worker não comprova instalação no iOS ou Android. Os exercícios de áudio usam a API do navegador sem substituir o decodificador por um simulador.

Para comparar dois builds, com a exportação já em `front-end/dist` e a porta local 8190 livre, execute `scripts/measure-pwa` a partir da raiz. Os cinco contextos de 390 × 844 fazem o primeiro passo da entrada, sem autenticar. A duração do evento mais lento por contexto é uma aproximação local e não representa o INP de campo.
