"""Materialize VM configuration from references without logging credentials."""

import base64
import json
import os
import subprocess
import sys
from pathlib import Path

from runtime import cloud, metadata, runtime

ROOT = Path('/opt/fudia-chat')


def materialize():
    config = json.loads((ROOT / 'application.json').read_text())
    values = dict(config['environment'])
    project = metadata('project/project-id')
    for name, reference in config['secrets'].items():
        secret, version = reference.split(':')
        response = json.loads(cloud(
            f'https://secretmanager.googleapis.com/v1/projects/{project}/secrets/{secret}/versions/{version}:access'
        ))
        values[name] = base64.b64decode(response['payload']['data']).decode()
    values['REDIS_URL'] = 'redis://default:' + runtime()['redisPassword'] + '@127.0.0.1:6379/0'
    if any('\n' in str(value) or '\r' in str(value) for value in values.values()):
        raise RuntimeError('Multiline container environment rejected')
    target = Path('/run/fudia-chat/application.env')
    target.write_text(''.join(f'{name}={value}\n' for name, value in values.items()))
    target.chmod(0o600)


def pull():
    config = json.loads((ROOT / 'application.json').read_text())
    image = config['image']
    registry = image.split('/')[0]
    token = json.loads(metadata('instance/service-accounts/default/token'))['access_token']
    environment = {**os.environ, 'DOCKER_CONFIG': '/run/fudia-chat/docker-auth'}
    try:
        subprocess.run(['docker', 'login', '-u', 'oauth2accesstoken', '--password-stdin', registry],
                       input=token.encode(), env=environment, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['docker', 'pull', image], env=environment, check=True)
    finally:
        subprocess.run(['docker', 'logout', registry], env=environment, stdout=subprocess.DEVNULL, check=False)


if __name__ == '__main__':
    {'materialize': materialize, 'pull': pull}[sys.argv[1]]()
