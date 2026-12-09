# Conferente de Notas Fiscais

Sistema **100% offline e nativo para Windows** (PowerShell + .NET, sem necessidade de Node.js ou instalação) com interface web local no navegador para conferência física de notas fiscais a partir de arquivos CSV e emissão de relatórios para impressão.

## Como usar

1. Dê um duplo clique em **`Iniciar_Conferente.bat`**.
2. Escolha entre **Busca Automática** (digite o nome do CSV) ou **Busca Manual** (abre a janela do Windows).
3. Informe o número da NF (e opcionalmente o valor) para localizar todas as linhas correspondentes e clique em **Confirmar**.
4. Ao finalizar, clique em **Emitir Relatórios** para visualizar e imprimir em formato A4 Paisagem:
   - **Relatório Geral** (todas as notas do CSV, com separação automática por mudança de `Item`)
   - **Relatório de Notas Não Confirmadas** (apenas pendências)

## Recursos principais

- **100% nativo Windows (PowerShell + .NET):** zero dependências externas, funciona offline.
- **Instância única + encerramento automático:** evita múltiplas abas/servidores e encerra o PowerShell automaticamente ao fechar a aba do navegador.
- **Progresso salvo em disco:** salva cada confirmação automaticamente e permite retomar de onde parou caso o navegador feche.
- **Suporte a notas em múltiplos itens:** exibe todas as ocorrências de uma NF em diferentes itens com confirmação individual.
