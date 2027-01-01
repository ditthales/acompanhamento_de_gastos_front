#!/usr/bin/env bash
# Procura a prova de que este conteúdo já passou nos testes (FE-182, D-059): um artefato com o nome dado, gravado
# quando todos os jobs passaram. Só para o GitHub Actions. Uso: find-proof.sh <nome do artefato>
# FORCE=true ignora a prova. Saída em $GITHUB_OUTPUT: `proven=true|false`.
set -euo pipefail
name=$1

run=
if [[ ${FORCE:-} != true ]]; then
  # Só vale a prova deste repositório, não a de um fork. Se a consulta falhar, testa tudo.
  run=$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$name&per_page=100" --jq '
    [.artifacts[] | select(.expired | not) | .workflow_run
      | select(.head_repository_id == .repository_id) | .id][0] // empty') || run=
fi
proven=false
note="Sem a prova $name: os testes rodam."
if [[ $run =~ ^[0-9]+$ ]]; then
  proven=true
  note="Este conteúdo já passou nos testes [nesta execução]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$run). Nada a repetir."
fi
echo "$note" | tee -a "$GITHUB_STEP_SUMMARY"
echo "proven=$proven" >>"$GITHUB_OUTPUT"
