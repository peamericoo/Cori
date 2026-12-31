# Cori no celular · acesso e aparência

A entrada conserva a paisagem e pede primeiro o e-mail. **Outras formas de entrar** reúne ativação, recuperação, convite e guia. Depois de entrar com senha, a pessoa escolhe como voltar. Os dois perfis usam a mesma tela.

| Entrada | Escolha de acesso | Próxima vez com chave |
|---|---|---|
| ![E-mail e botão Continuar](revisao/acesso/profissional-inicio.png) | ![Chave, automático ou só desta vez](revisao/acesso/profissional-escolha.png) | ![Acesso com a chave do aparelho](revisao/acesso/paciente-chave.png) |

## Fundo contínuo

O primeiro desenho repetia grupos alinhados com margens vazias. Agora os motivos individuais variam em tamanho, posição e inclinação. Os que cruzam uma borda continuam na borda oposta, inclusive nos cantos. As dez composições originais usam ilustrações geradas para o Cori com ImageGen. Cada [máscara transparente](../front-end/public/patterns/) mede 1.240 × 1.240 px e cobre 620 px CSS por repetição. A cor vem da paleta ativa. As telas de leitura usam menos intensidade que a escolha de entrada. A foto e os cartões ficam acima dos traços.

**Conta → Aparência → Papel de parede** permite alternar entre Corujas, Mar aberto, Oliveiras, Ilhas gregas, Luar, Jardim, Cerâmica, Aconchego, Gatinhos e Pomar. As miniaturas exibem um motivo inteiro. A escolha fica no navegador e vale também para a próxima entrada. Íris substitui Mata como padrão. Há ainda Mar e Caju. O rodapé respeita a área segura e usa a cor do fundo. O navegador e o sistema operacional têm a palavra final sobre as barras externas. O manifesto usa Íris claro antes de o código da página assumir a cor.

| Escolha do desenho | Oliveiras | Tema Mar escuro |
|---|---|---|
| ![Dez miniaturas](revisao/acesso/profissional-papeis.png) | ![Oliveiras até as bordas](revisao/acesso/profissional-fundo-oliveiras.png) | ![Página inicial escura](revisao/acesso/paciente-mar.png) |

## Entrada em movimento

A paisagem ou o papel de parede acompanha a troca de tela durante 300 ms. Título, indicadores e cartões surgem em sequência. O aplicativo respeita a preferência por movimento reduzido. Os avisos de espera ficam ocultos nos primeiros 300 ms com movimento ativo. Os dados e os erros podem aparecer imediatamente.

[Vídeo da psicóloga](revisao/acesso/Cori-entrada-profissional.mp4) · [Vídeo do paciente](revisao/acesso/Cori-entrada-paciente.mp4)

![Quadros das duas entradas gravadas no Chromium](revisao/acesso/movimento.png)

| Psicóloga | Paciente |
|---|---|
| ![Indicadores e agenda](revisao/acesso/profissional-painel.png) | ![Próxima consulta e diário](revisao/acesso/paciente-painel.png) |

## Como voltar à conta

- **Usar chave de acesso** pede a verificação do sistema, que pode oferecer Face ID, digital ou PIN. O dispositivo ou gerenciador de chaves guarda o segredo. O servidor recebe a chave pública e os metadados necessários à verificação. Não recebe biometria. A senha continua disponível como alternativa.
- **Entrar automaticamente** é opcional e foi pensado para um aparelho pessoal. Quem desbloquear o aparelho poderá abrir o Cori. A sessão pode durar até 15 dias por padrão, sem prorrogar o prazo a cada renovação. O cookie de renovação é HttpOnly, SameSite Strict e Secure em HTTPS. O armazenamento local guarda a preferência de entrada ou a indicação de saída pendente. Uma saída offline impede a retomada local enquanto a revogação aguarda conexão.
- **Só desta vez** mantém a sessão atual sem cadastrar chave ou habilitar retomada. Em **Conta → Segurança de entrada**, é possível administrar chaves e sair do aparelho.

A API usa [WebAuthn 3.1.0](https://pypi.org/project/webauthn/3.1.0/). Exige origem autorizada, verificação do usuário e desafio descartável em Redis por até 120 segundos. O cadastro exige validação de senha nos últimos cinco minutos. O servidor aceita até dez chaves por conta. A exclusão revoga as sessões vinculadas. A recuperação de senha invalida chaves e sessões.

## O que foi verificado

A [etapa anterior](refinamento.md) documenta as decisões de produto, o estado inicial, o histórico dos commits e os testes anteriores. Esta rodada usou apenas dados fictícios e serviços locais descartáveis.

| Ensaio | Resultado |
|---|---|
| API e esquema | 181 testes passaram. Ruff, mypy, verificação de dependências, migração 0018 e ensaio de restauração passaram. Houve um aviso de depreciação de Starlette e AnyIO |
| Cliente | 156 testes em 42 suítes. TypeScript, ESLint e exportação da PWA passaram |
| [Entrada em Chromium](../front-end/e2e/access.py) | A profissional reabriu com cookie. O paciente cadastrou e usou uma chave virtual. As duas sessões foram revogadas e não voltaram após recarga. A captura de movimento começa depois da senha |
| Fundos | Dez máscaras em ambos os perfis. O teste percorre linhas e colunas, verifica continuidade nos dois eixos, troca entre abas e persistência. A entrada solicitou apenas o arquivo escolhido em 320, 390 e 1.440 px. [Resultados](revisao/acesso/validacao.txt) |
| [Bateria funcional](../front-end/e2e/README.md) | 11 roteiros, 84 variantes das duas telas iniciais, 139 medições de geometria, toque, teclado, movimento reduzido, recarga, diário, consultas, pagamentos e triagem. Depois do ajuste final nos avisos de espera, os testes de entrada, navegação profissional e portal do paciente foram repetidos |

A prova em Chromium Linux inclui um autenticador virtual. Permanecem sem comprovação Face ID e digital físicos, instalação, WebKit e a aparência das barras do sistema em iPhone e Android reais.

## Custo da entrada

Cinco contextos novos de Chromium em 390 × 844, servidos localmente, com movimento reduzido. [Amostras iniciais](revisao/before-perf.txt), [primeira revisão](revisao/final-perf.txt) e [rodada atual](revisao/acesso/perf.txt). O gzip foi calculado por arquivo. Os tempos variam com a carga do ambiente e não medem a rede do usuário.

| Medida | Inicial | Primeira revisão | Agora |
|---|---:|---:|---:|
| JavaScript e CSS em bytes | 2.310.409 | 1.857.238 | 1.886.874 |
| JavaScript e CSS em gzip | 646.644 | 513.189 | 522.694 |
| LCP mediano em ms | 444 | 400 | 396 |
| Deslocamento acumulado sem interação | 0 | 0 | 0 |
| Maior evento por sessão, mediana em ms | 40 | 32 | 40 |

O pacote comprimido cresceu 9.505 bytes sobre a primeira revisão e ficou 19,2% abaixo do inicial. As imagens são separadas. O fundo de corujas tem 121.304 bytes. Juntos os dez arquivos somam 1.126.756 bytes. A medição de eventos é local e não substitui o INP de campo.

## Versão para revisão

A [PR 1](https://github.com/peamericoo/Cori/pull/1) reúne as alterações em `codex/cori-experience-refinement`. [API e migração](https://github.com/peamericoo/Cori/commit/1e78ffa1b944ad8deaf79a7e7b4e82487e82338a) · [PWA e testes](https://github.com/peamericoo/Cori/commit/7362ea07ea60b6cd5f5d2945fba7801db2bad301) · [Avisos de espera](https://github.com/peamericoo/Cori/commit/c63c81904b6a52c50f47b660f349ec849f78bf54).

A versão exige API e PWA compatíveis, [revisão 0018](../backend/alembic/versions/20260318_0018_passkeys.py), Redis e a origem exata da PWA em `WEB_ORIGINS`. Use HTTPS e mantenha PWA e API no mesmo site para o cookie Strict. Ao escolher o domínio da PWA, considere que mudar o domínio pode exigir cadastrar as chaves novamente. A revisão 0016 continua protegendo estruturas de Atividades que contenham dados. Verifique cópia recuperável e autorização antes de qualquer intervenção. Esta revisão não foi implantada no Railway e não criou contas reais.

### Cookie na hospedagem do Railway

Os endereços públicos da PWA e da API do Railway pertencem a sites diferentes para o navegador. A imagem Docker do cliente ativa `EXPO_PUBLIC_SESSION_PROXY=1`. Nesse modo, as três operações POST de lembrar, retomar e esquecer passam pela própria origem do cliente. O servidor valida a origem e o tipo de conteúdo, encaminha apenas para a API configurada e mantém as proteções do cookie. Não guarda os corpos nem encaminha os demais cookies. O restante da API continua direto. O ensaio `scripts/isolated pwa access` também exercita esse caminho.
