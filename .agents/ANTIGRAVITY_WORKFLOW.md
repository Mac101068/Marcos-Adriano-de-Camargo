# Fluxo de trabalho do agente Antigravity — RoboFluxoB3

Use este roteiro quando o CEO pedir diagnóstico ou correção no RoboFluxoB3. O agente do Antigravity executa o trabalho no computador do usuário; o assistente prepara o escopo e revisa as evidências retornadas. Responda em português.

## Prompt-base para copiar

```text
Você está trabalhando no RoboFluxoB3. Siga AGENTS.md integralmente e não extrapole o escopo abaixo.

PEDIDO DO CEO:
[descreva o problema ou resultado desejado]

ESCOPO AUTORIZADO:
[diagnóstico somente leitura / diagnóstico e correção local / execução de testes / commit / publicação — explicitar cada permissão]

RESTRIÇÕES DE SEGURANÇA:
- Nunca enviar ordens reais nem liberar ordens. A ponte deve ser iniciada somente por .\_reiniciar_ponte.ps1, que define ORDERS_BLOCKED=1. Não iniciar/reiniciar a ponte sem autorização explícita para fazê-lo.
- Não clicar em ARM, desbloqueio, compra, venda, zerar posições ou qualquer controle que possa alterar ordens/conta.
- Não alterar credenciais, tokens, conta MT5, magic numbers, travas, sizing ou parâmetros de risco fora do escopo aprovado.
- Nenhum commit, push, merge, reset, force push ou publicação sem pedido explícito do CEO. Não inclua arquivos alheios ao pedido.
- Não baixar dados de mercado sem autorização explícita.
- Preserve alterações locais existentes. Antes de editar, registre git status e examine os diffs relevantes. Não sobrescreva arquivos com mudanças de outra ferramenta.

MÉTODO:
1. Confirme pasta, branch e repositórios envolvidos. RoboFluxoB3 e interface_github são árvores Git separadas; verifique cada status antes de atuar na respectiva árvore.
2. Formule hipótese a partir de evidências, não da aparência isolada. Se o problema envolver navegador, inspecione a página realmente aberta: URL, estado visível, console, falhas de rede/WebSocket, requests e horário. Não apenas descreva o screenshot.
3. Correlacione navegador com processo e logs corretos. Para ponte: processo Python, porta 8765, autenticação WebSocket, logs atuais e status do terminal MT5. O status remoto pode estar desatualizado; diferencie desconectado, não autenticado, erro de token e conectado sem ticks.
4. Para gráfico Renko, verifique separadamente: conexão/autenticação; recebimento de ticks ao vivo; backfill histórico; símbolo/ativo; tamanho do box; filtros e tratamento dos eventos no frontend. Mercado fechado não produz ticks ao vivo; determine se o histórico deveria preencher o gráfico.
5. Carregue a skill de projeto aplicável em .agents/skills/ (por exemplo, ponte-mt5 ou interface-react). Inspecione o código e o log da execução atual, não assuma que logs antigos descrevem a sessão atual.
6. Se o pedido for somente diagnóstico, não edite. Se correção local estiver autorizada, faça a menor alteração que corrija a causa evidenciada e acrescente/ajuste teste de regressão apropriado. Não faça refatorações adicionais.
7. Valide com os comandos de AGENTS.md e registre comando, saída e limitações. Use sempre o venv do projeto para testes Python. Não declare testes aprovados se não foram executados.
8. Se depender de uma ação no PC que você não consegue executar, forneça um comando PowerShell seguro e exato para o CEO. Diga o efeito, pré-requisitos e confirmação a esperar; nunca peça que libere a trava de ordens.

ENTREGA OBRIGATÓRIA:
- Diagnóstico: causa confirmada ou hipóteses separadas por evidência; indique o que não foi possível verificar.
- Ações: arquivos alterados e explicação curta, ou diga explicitamente que não alterou nada.
- Verificação: comandos executados e resultados reais, incluindo falhas/limites.
- Próximo passo: somente uma ação segura e concreta para o CEO, se necessária.
- Estado final do Git por árvore: branch, arquivos alterados e se houve commit/push. Nunca omita arquivos preexistentes não relacionados.
```

## Prompt rápido: navegador, ponte e gráfico

```text
Investigue o problema descrito abaixo na sessão atual do navegador e no RoboFluxoB3. Primeiro apenas observe: URL e página aberta, console do navegador, erros de rede/WebSocket, estado de autenticação, logs recentes da ponte e processo/porta 8765. Não clique em controles operacionais. Não inicie nem reinicie processos, não envie ordens e não altere arquivos ainda.

PROBLEMA:
[cole a descrição do CEO]

Separe o diagnóstico em (1) navegador/interface, (2) ponte/autenticação, (3) MT5/mercado e (4) fluxo de ticks/backfill/Renko. Determine se a desconexão e o gráfico vazio têm a mesma causa. Apresente evidências com horários e trechos relevantes, diferencie logs antigos dos atuais e indique a menor correção possível. Aguarde aprovação antes de editar ou reiniciar a ponte.
```

## Regras de interpretação para status operacional

- `DISCONNECTED` não comprova que o servidor remoto esteja bloqueado ou liberado: a interface pode estar exibindo o último estado conhecido. Trate o estado remoto como desconhecido até autenticação e atualização atual.
- `ORDERS_BLOCKED=1` é uma trava de segurança. Nunca recomende removê-la como solução para conexão, gráfico vazio ou ausência de ticks.
- Ausência de ticks ao vivo em mercado fechado é esperada; isso não explica, por si só, falha de backfill histórico.
- Uma mensagem de erro no log é evidência da tentativa registrada, não prova de que corresponda ao navegador/sessão atual. Correlacione horário, cliente e reconexão.
- Código de backend e interface vivem em repositórios separados; mudanças nos dois exigem validação e publicação independentes, somente com autorização.
