#!/usr/bin/env python3
"""Root-owned VM release gate: immutable image, readiness, automatic rollback."""

import fcntl
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0,'/opt/fudia-chat')
from runtime import metadata
from application import pull

ROOT=Path('/opt/fudia-chat')


def ready():
    for _ in range(45):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8010/ready',timeout=5) as response:
                if response.status==200:return True
        except OSError:pass
        time.sleep(2)
    return False


def restart(config):
    temporary=ROOT/'application.next.json'
    temporary.write_text(json.dumps(config));temporary.chmod(0o600)
    os.replace(temporary,ROOT/'application.json')
    (ROOT/'application-image.env').write_text('CHAT_APP_IMAGE='+config['image']+'\n')
    subprocess.run(['systemctl','restart','fudia-chat-app.service'],check=True)


def main():
    if os.geteuid()!=0:raise RuntimeError('Root required')
    with (ROOT/'release.lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        release=json.loads(metadata('instance/attributes/chat-release'))
        project=metadata('project/project-id')
        pattern=rf'us-central1-docker\.pkg\.dev/{re.escape(project)}/artifact-fudia-dev/fudia-concierge@sha256:[a-f0-9]{{64}}'
        if not re.fullmatch(pattern,release.get('image','')) or not re.fullmatch(r'[a-f0-9]{40}',release.get('sha','')):
            raise RuntimeError('Invalid immutable release descriptor')
        before=json.loads((ROOT/'application.json').read_text())
        candidate={**before,'image':release['image'],'sha':release['sha']}
        # Pull while the previous process keeps serving traffic.
        (ROOT/'application.json').write_text(json.dumps(candidate))
        try:pull()
        finally:(ROOT/'application.json').write_text(json.dumps(before))
        try:
            restart(candidate)
            if not ready():raise RuntimeError('Candidate failed readiness')
        except Exception:
            restart(before)
            if not ready():raise RuntimeError('Rollback failed readiness') from None
            raise RuntimeError('Candidate rejected; previous image restored') from None
        (ROOT/'application.previous.json').write_text(json.dumps(before))
        (ROOT/'application.previous.json').chmod(0o600)
        print('VM release ready: '+release['sha'])


if __name__=='__main__':
    main()
