"""Build an offline synchronized gallery from local, synthetic CDP runs."""

from pathlib import Path
import base64
import json
import os
import subprocess
import sys
from zipfile import ZipFile, ZIP_STORED

HERE = Path(__file__).resolve().parent
ROOT = Path(sys.argv[1]).resolve()
OUT = Path(sys.argv[2]).resolve()
OUT.mkdir(exist_ok=True, parents=True)
assert os.environ.get("CORI_SYNTHETIC_TEST") == "1"

CHAPTERS = {
    "legado": (
        "Códigos antigos",
        "Campos de sessões, caixa de avisos e preferências. Os códigos e as respostas são fictícios. Neste percurso, os acessos usam as rotas de compatibilidade.",
    ),
    "edit": (
        "Consulta e histórico",
        "Confira a passagem da confirmação de cancelamento para o histórico e a volta à consulta. O ensaio encerra sem cancelar a sessão.",
    ),
    "validation": (
        "Validação e descarte",
        "Observe o campo de horário inválido e a confirmação antes de descartar o rascunho.",
    ),
    "help": (
        "Ajuda na consulta",
        "Avance e volte nos passos da Cori. Ao fechar, o formulário continua no mesmo ponto.",
    ),
    "install": (
        "Instruções de instalação",
        "Acompanhe a saída do diálogo. O foco retorna ao botão que abriu as instruções.",
    ),
    "04-consulta": (
        "Abrir e fechar consulta",
        "Observe o rodapé da consulta e o escurecimento do fundo. A altura saltava cerca de 234 px na abertura. Na saída, o painel voltava a aparecer por um quadro.",
    ),
    "08-menu": (
        "Menu e horários",
        "O cabeçalho saía do fluxo e a área sob o menu ficava vazia. Compare o segundo toque em Menu e a entrada em Disponibilidade.",
    ),
    "01-abertura": (
        "Abrir e reabrir",
        "Acompanhe a coruja até a passagem para o login. A animação respeita a preferência do aparelho e a tela de fundo continua presente.",
    ),
    "02-acesso": (
        "Login, ajuda e convite",
        "Compare a altura da paisagem ao abrir as opções e voltar. A gravação termina antes do preenchimento da senha.",
    ),
    "03-chegada": (
        "Do acesso ao início",
        "Observe a passagem da escolha de acesso para o painel, os passos do guia e a barra inferior.",
    ),
    "05-agenda": (
        "Dia, semana, mês e ano",
        "A mudança de período atualiza os resultados no lugar. Compare as bordas da agenda e o tamanho das letras nas mudanças de altura.",
    ),
    "06-pacientes": (
        "Contatos e histórico",
        "Abra o histórico e compare o recolhimento do contato e a volta ao cartão.",
    ),
    "07-financeiro": (
        "Privacidade e pagamentos",
        "Alternância de valores, abertura da edição e retorno à lista. A gravação de uma alteração está em Salvar pagamento.",
    ),
    "09-triagem": (
        "Convite de triagem",
        "Avanço, retorno e fechamento. O formulário não envia convite e a tela do consultório continua atrás dele.",
    ),
    "10-conta": (
        "Consultório e acessos",
        "Compare a navegação pelo menu, o painel de segurança e a troca de papel de parede e tema.",
    ),
    "11-retorno": (
        "Reabrir e sair",
        "Retorno a uma sessão de teste e encerramento. A autenticação usa apenas um aparelho virtual ou uma sessão descartável.",
    ),
    "12-cadastro": (
        "Cadastrar contato",
        "Confira a validação de telefone, a correção do campo e a volta para a lista depois do salvamento.",
    ),
    "13-agendar": (
        "Criar consulta",
        "Percorra as etapas do agendamento, o aviso de horário inválido, a revisão e a conclusão.",
    ),
    "14-pagamento": (
        "Salvar pagamento",
        "Marcação sintética de pagamento recebido. Observe o diálogo até o retorno à lista. Não há transação financeira.",
    ),
    "15-sincronia": (
        "Duas sessões ao vivo",
        "Justificativa, recusa, reagendamento, aviso, confirmação, observação e cancelamento. A outra pessoa pode estar agindo enquanto esta tela permanece parada.",
    ),
    "04-consultas": (
        "Calendário e resposta",
        "Na recusa, a área de conteúdo perdia todos os elementos por um quadro. Compare o título, a mensagem e a volta ao horário.",
    ),
    "05-humor": (
        "Humor e sentimentos",
        "Expressões, opções e etapas do diário com dados de demonstração. Compare a posição dos controles ao retornar.",
    ),
    "06-diario": (
        "Escrita e revisão",
        "O diário entrava com dois efeitos independentes na mesma opacidade. Confira a prévia, a edição e o retorno ao início.",
    ),
    "07-conta": (
        "Avisos e preferências",
        "Confira as seções expansíveis, o papel de parede, a segurança e a troca de tema.",
    ),
    "conditions": (
        "Toques interrompidos",
        "Ciclos rápidos de interação. Selecione a ação e avance quadro a quadro. Os ensaios incluem intervalos de 100 e 500 ms.",
    ),
    "cdp": (
        "Sequência cronometrada",
        "Esta é a execução gravada da medição de desempenho. Os ensaios sem gravação foram medidos separadamente.",
    ),
    "cold": (
        "Primeira abertura",
        "Na captura anterior, a paisagem sumia e voltava perto de 3,53 s. Compare a passagem para a tela de acesso quadro a quadro.",
    ),
    "slow": (
        "Rede lenta",
        "A fonte teve atraso adicional de 1,2 s. A primeira foto teve 2,4 s e a próxima, 7 s. Observe como a foto anterior permanece até a nova estar pronta.",
    ),
    "resize": (
        "Girar a tela",
        "A versão larga da paisagem teve atraso adicional de 650 ms. O vídeo preserva a rotação do viewport dentro de um quadro fixo.",
    ),
}


def enc(data):
    return base64.b64encode(data).decode()


def track(src):
    d = json.loads((src / "times.json").read_text())
    if "cdp" in d:
        ts = sorted(t for f, t in d["cdp"])
        acts = []
    else:
        ts = sorted(d["frames"])
        acts = [(a["label"], max(0, a["at"] - ts[0])) for a in d.get("actions", [])]
        if "marks" in d:
            acts = [(a[0], a[1]) for a in d["marks"]]
    assert not d.get("errors"), src
    path = src.with_suffix(".mp4")
    frames = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "packet=pts_time",
                "-of",
                "json",
                str(path),
            ]
        )
    )
    pts = sorted(float(item["pts_time"]) for item in frames["packets"])
    assert len(pts) in (len(ts), len(ts) + 1), (src, len(pts), len(ts))
    drift = max(abs(p - (t - ts[0])) for t, p in zip(ts, pts))
    assert drift < 0.004, (src, drift)
    fps = (len(ts) - 1) / (ts[-1] - ts[0])
    return {
        "ts": pts[: len(ts)],
        "fps": f"{fps:.1f}".replace(".", ","),
        "data": enc(path.read_bytes()),
    }, acts


def sources():
    for role, name in [("profissional", "Psicóloga"), ("paciente", "Paciente")]:
        for key in CHAPTERS:
            if key in ("conditions", "cdp"):
                yield (
                    name,
                    role + "-" + key,
                    key,
                    [
                        ROOT / "stress" / stage / (role + "-" + key)
                        for stage in ["before", "after"]
                    ],
                )
            elif (
                role == "profissional" and (ROOT / "dialogs" / "before" / key).is_dir()
            ):
                yield (
                    name,
                    role + "-" + key,
                    key,
                    [ROOT / "dialogs" / stage / key for stage in ["before", "final"]],
                )
            elif (
                key == "legado"
                and role == "paciente"
                and (ROOT / "extra" / "before" / key).is_dir()
            ):
                yield (
                    name,
                    role + "-" + key,
                    key,
                    [ROOT / "extra" / stage / key for stage in ["before", "final"]],
                )
            elif (ROOT / "beforefull" / (role + "-" + key)).is_dir():
                yield (
                    name,
                    role + "-" + key,
                    key,
                    [
                        ROOT / stage / (role + "-" + key)
                        for stage in ["beforefull", "afterfull"]
                    ],
                )
    for key in ["cold", "slow", "resize"]:
        yield (
            "Abertura e imagens",
            "foto-" + key,
            key,
            [ROOT / "scenery" / stage / key for stage in ["before", "final"]],
        )


rows = []
with ZipFile(OUT / "Cori-gravacoes.zip", "w", compression=ZIP_STORED) as z:
    for role, slug, key, pair in sources():
        media, actions = zip(*(track(src) for src in pair))
        title, note = CHAPTERS[key]
        events = []
        pending = list(actions[1])
        for label, t in actions[0]:
            idx = next(
                (i for i, (other, _) in enumerate(pending) if other == label), None
            )
            if idx is None:
                continue
            events.append([label, round(t, 4), round(pending[idx][1], 4)])
            del pending[: idx + 1]
        if key == "cold":
            events.append(["Fim da abertura", 3.511, 2.997])
        if key == "resize":
            events.append(["Nova orientação", 1.204, 1.101])
        for src, side in zip(pair, ["antes", "depois"]):
            z.write(src.with_suffix(".mp4"), f"{side}/{slug}.mp4")
            z.write(src / "times.json", f"{side}/tempos/{slug}.json")
        print(slug, len(events), [len(m["ts"]) for m in media])
        rows.append(
            dict(id=slug, role=role, title=title, note=note, media=media, events=events)
        )
template = (HERE / "motion_gallery.html").read_text()
logo = enc((HERE.parent / "public/guide/cori0.png").read_bytes())
html = (
    template.replace("__N__", str(len(rows)))
    .replace("__OWL__", logo)
    .replace(
        "__DATA__",
        json.dumps(rows, ensure_ascii=False, separators=(",", ":")).replace(
            "</", "<\\/"
        ),
    )
)
(OUT / "Cori-movimento.html").write_text(html)
