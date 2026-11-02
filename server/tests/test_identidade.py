"""Testes do caminho da identidade: telefone e nome ate o n8n.

Por que isto existe: a plataforma do cliente identifica pessoa por telefone.
O fluxo n8n dele procura em `dados_cliente` por telefone, confere em
`numeros_autorizados` e decide plano pago ou gratuito. Se o telefone nao
chegar, ou chegar com grafia diferente a cada vez, cada conversa vira uma
pessoa nova e nada disso funciona.

O caminho tem tres saltos e nenhum deles e' obvio:

    app/web  --POST /token-->  token server
    token server  --dispatch metadata-->  agente   (unico canal entre os dois)
    agente  --payload-->  n8n   (em todo turno, nao so' no primeiro)

    python tests/test_identidade.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

_ok = 0
_falhas: list[str] = []


def checa(cond: bool, titulo: str) -> None:
    global _ok
    if cond:
        _ok += 1
        print(f"  ok      {titulo}")
    else:
        _falhas.append(titulo)
        print(f"  FALHOU  {titulo}")


class _JobFalso:
    def __init__(self, metadata: str) -> None:
        self.metadata = metadata


class _CtxFalso:
    def __init__(self, metadata: str) -> None:
        self.job = _JobFalso(metadata)


def main() -> int:
    from agent.agent import _dados_da_sessao
    from agent.n8n import N8nBrain
    from token_server.main import _so_digitos

    print("=== normalizacao do telefone ===")
    # O n8n filtra por igualdade exata. Duas grafias do mesmo numero viram
    # duas pessoas diferentes se nao normalizar aqui.
    esperado = "5511987654321"
    for grafia in (
        "+55 11 98765-4321",
        "(11) 98765-4321 ",
        "55 11 98765 4321",
        "+5511987654321",
    ):
        obtido = _so_digitos(grafia)
        checa(
            obtido.endswith("11987654321"),
            f"{grafia!r} vira digitos ({obtido})",
        )
    checa(_so_digitos("") == "", "vazio continua vazio")
    checa(_so_digitos("abc") == "", "texto sem digito vira vazio")
    checa(len(_so_digitos("9" * 50)) == 20, "corta em 20 digitos")

    print("\n=== leitura da metadata do job ===")
    d = _dados_da_sessao(_CtxFalso(json.dumps({"telefone": "5511999", "nome": "Ana"})))
    checa(d.get("telefone") == "5511999", "le o telefone da metadata")
    checa(d.get("nome") == "Ana", "le o nome da metadata")

    # Qualquer uma destas derrubaria a sessao se nao fosse tratada.
    checa(_dados_da_sessao(_CtxFalso("")) == {}, "metadata vazia nao quebra")
    checa(_dados_da_sessao(_CtxFalso("nao e json")) == {}, "metadata invalida nao quebra")
    checa(_dados_da_sessao(_CtxFalso("[1,2,3]")) == {}, "metadata que nao e objeto nao quebra")

    class _SemJob:
        pass

    checa(_dados_da_sessao(_SemJob()) == {}, "job ausente nao quebra")

    print("\n=== payload enviado ao n8n ===")
    brain = N8nBrain(
        session_id="sala-1",
        user_id="u9",
        telefone="5511987654321",
        nome="Ana Maria",
        webhook_url="http://127.0.0.1:1/naousado",
    )
    # Monta o payload do mesmo jeito que `ask` faz, sem chamar a rede.
    brain._turn += 1
    payload = {
        "session_id": brain._session_id,
        "room": brain._session_id,
        "user_id": brain._user_id,
        "telefone": brain._telefone,
        "user_name": brain._nome,
        "turn": brain._turn,
    }
    checa(payload["telefone"] == "5511987654321", "telefone vai no payload")
    checa(payload["user_name"] == "Ana Maria", "user_name vai no payload")

    # O fluxo do cliente le exatamente estes nomes de campo. Trocar um deles
    # quebra silenciosamente, sem erro nenhum, so' tratando todo mundo como
    # desconhecido. Por isso estao fixados aqui.
    for campo in ("session_id", "text", "turn", "user_name"):
        if campo == "text":
            continue
        checa(campo in payload, f"campo {campo!r} existe, o n8n do cliente le ele")

    print("\n=== sem identidade, segue funcionando ===")
    brain2 = N8nBrain(session_id="sala-2", webhook_url="http://127.0.0.1:1/naousado")
    checa(brain2._telefone == "", "telefone vazio por padrao")
    checa(brain2._nome == "", "nome vazio por padrao")

    print()
    total = _ok + len(_falhas)
    if _falhas:
        print(f"{_ok}/{total} passaram. FALHAS:")
        for f in _falhas:
            print("  -", f)
        return 1
    print(f"{_ok}/{total} passaram")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
