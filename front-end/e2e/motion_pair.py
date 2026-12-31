"""Optional synchronized screencasts, restricted to the authenticated synthetic pair."""

import base64
import json
import os
from pathlib import Path
import time


class PairRecording:
    def __init__(self, professional, patient):
        assert os.environ.get("CORI_SYNTHETIC_TEST") == "1"
        self.tracks = {}
        self.actions = []
        self.page = professional
        for role, page in [("profissional", professional), ("paciente", patient)]:
            assert page.url.startswith("http://localhost:8090/")
            assert page.locator(".co-app-bar").is_visible()
            page.emulate_media(reduced_motion="no-preference")
            client = page.context.new_cdp_session(page)
            path = Path(os.environ["CORI_WEB_EVIDENCE"]) / (role + "-15-sincronia")
            path.mkdir(exist_ok=True, parents=True)
            frames = []
            self.tracks[page] = (role, client, path, frames)

            def frame(ev, client=client, path=path, frames=frames):
                index = len(frames)
                frames.append(ev["metadata"]["timestamp"])
                (path / f"{index:05}.jpg").write_bytes(base64.b64decode(ev["data"]))
                client.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})

            client.on("Page.screencastFrame", frame)
            client.send(
                "Page.startScreencast",
                {"format": "jpeg", "quality": 92, "everyNthFrame": 1},
            )
        self.page.wait_for_timeout(260)

    def mark(self, scope, label):
        self.page.wait_for_timeout(480)
        page = scope if scope in self.tracks else scope.page
        self.actions.append(
            {"label": self.tracks[page][0] + " · " + label, "at": time.time()}
        )

    def finish(self):
        self.page.wait_for_timeout(890)
        for role, client, path, frames in self.tracks.values():
            client.send("Page.stopScreencast")
            assert len(frames) > 15, role
            (path / "times.json").write_text(
                json.dumps(
                    {"frames": frames, "actions": self.actions, "errors": []},
                    ensure_ascii=False,
                )
            )
