import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workflow = readFileSync(join(root, '.github/workflows/e2e-live.yml'), 'utf8');
const providerKeys = {
  openai: 'E2E_OPENAI_CREDENTIAL',
  anthropic: 'E2E_ANTHROPIC_CREDENTIAL',
  kimi: 'E2E_KIMI_CREDENTIAL',
};
const sharedNames = [
  'E2E_DO_TOKEN',
  'E2E_TS_OAUTH_CLIENT_ID',
  'E2E_TS_OAUTH_CLIENT_SECRET',
  'E2E_TG_TOKEN',
  'E2E_TG_CHAT_ID',
  'E2E_TG_API_ID',
  'E2E_TG_API_HASH',
  'E2E_TG_SESSION',
];
const settingNames = [...sharedNames, ...Object.values(providerKeys)];
const dummy = 'aideploy-dummy-value';
const shared = Object.fromEntries(sharedNames.map((name) => [name, dummy]));

function preflight(provider: string, settings: Record<string, string | undefined>) {
  const result = spawnSync('/bin/bash', [join(root, 'cli/scripts/e2e-live-preflight.sh'), provider], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ...settings },
  });
  expect(result.stdout + result.stderr).not.toContain(dummy);
  return result;
}

function job(name: string): string {
  const match = workflow.match(new RegExp(`^  ${name}:\\n(?:^ {4}.*\\n|^\\n)*`, 'm'));
  expect(match).not.toBeNull();
  return match![0];
}

function stepScript(jobName: string, stepName: string): string {
  const step = job(jobName).split(`- name: ${stepName}\n`)[1];
  return step.split('        run: |\n')[1].split(/\n      - /)[0];
}

describe('live E2E preflight', () => {
  it('reports all missing names in one error', () => {
    const result = preflight('openai', {});
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(
      `::error::Missing required E2E settings: ${[...sharedNames, providerKeys.openai].join(' ')}\n`,
    );
  });

  it.each(Object.entries(providerKeys))('requires the %s setting', (provider, setting) => {
    expect(preflight(provider, { ...shared, [setting]: dummy }).status).toBe(0);
    for (const missing of [undefined, '', ' \t\r\n ']) {
      for (const name of [...sharedNames, setting]) {
        const result = preflight(provider, { ...shared, [setting]: dummy, [name]: missing });
        expect(result.status).toBe(1);
        expect(result.stderr).toBe(`::error::Missing required E2E settings: ${name}\n`);
      }
    }
  });

  it.each(['openai', 'anthropic'] as const)('never substitutes Kimi for %s', (provider) => {
    const result = preflight(provider, { ...shared, [providerKeys.kimi]: dummy });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(providerKeys[provider]);
  });

  it('rejects unrecognized providers without echoing them', () => {
    expect(preflight(dummy, shared).status).toBe(2);
  });

  it('gates the deploy matrix and covers every secret used by the workflow', () => {
    const triggers = workflow.split(/^on:\n/m)[1].split(/^\S/m)[0];
    expect([...triggers.matchAll(/^  (\w+):/gm)].map((match) => match[1])).toEqual([
      'workflow_dispatch',
    ]);
    expect(triggers).toContain('options: [both, openclaw, hermes]\n        default: both');
    expect(triggers).toContain('options: [rotate, openai, anthropic, kimi]\n        default: rotate');
    const preflightJob = job('preflight');
    expect(preflightJob).toContain('persist-credentials: false');
    expect(preflightJob).toContain('needs: prepare');
    expect(preflightJob).toContain('attempt: ${{ steps.settings.outputs.attempt }}');
    const deployJob = job('deploy-answer-destroy');
    expect(deployJob).toContain('needs: [prepare, preflight]');
    expect(deployJob).toContain('PREFLIGHT_ATTEMPT: ${{ needs.preflight.outputs.attempt }}');
    for (const name of ['preflight', 'deploy-answer-destroy', 'provider-cleanup', 'revoke-tailscale-key']) {
      expect(job(name)).toContain('environment: e2e');
    }
    const secrets = (yaml: string) => [...new Set(
      Array.from(yaml.matchAll(/secrets\.(\w+)(?=\s|})/g), (match) => match[1]),
    )].sort();
    expect(secrets(preflightJob)).toEqual([...settingNames].sort());
    expect(secrets(workflow)).toEqual(secrets(preflightJob));
  });

  it.each([['1', 1], ['', 1], ['2', 0]])('rejects stale preflight on rerun (%s)', (attempt, status) => {
    const guard = job('deploy-answer-destroy').split('        run: |\n')[1].split(/\n      - /)[0];
    expect(spawnSync('/bin/bash', ['-c', guard], {
      env: { PREFLIGHT_ATTEMPT: attempt, GITHUB_RUN_ATTEMPT: '2' },
    }).status).toBe(status);
  });

  it('matches all three providers explicitly in the workflow expressions', () => {
    const entries = Object.entries(providerKeys);
    const terms = entries.map(([provider, setting]) =>
      `needs.prepare.outputs.provider == '${provider}' && secrets.${setting}`);
    for (const [index, [, setting]] of entries.entries()) {
      expect(job('preflight')).toContain(`${setting}: \${{ ${terms[index]} || '' }}`);
    }
    expect(job('deploy-answer-destroy')).toContain(
      `AIDEPLOY_AI_KEY: \${{ ${terms.join(' || ')} || '' }}`,
    );
  });
});

describe('live E2E deployment', () => {
  it.each([['', false], ['false', false], ['true', true]])(
    'asks the npm registry only when this project publishes there (%s)',
    (publish, asks) => {
      expect(job('deploy-answer-destroy')).toContain('PUBLISH_NPM: ${{ vars.AIDEPLOY_PUBLISH_NPM }}');
      const tmp = mkdtempSync(join(tmpdir(), 'aideploy-e2e-install-'));
      const log = join(tmp, 'npm.log');
      try {
        writeFileSync(join(tmp, 'npm'), '#!/bin/bash\necho "$*" >> "$NPM_LOG"\nexit 1\n');
        chmodSync(join(tmp, 'npm'), 0o755);
        const script = stepScript(
          'deploy-answer-destroy',
          'install the exact released npm tarball without lifecycle scripts',
        );
        // The empty directory has no checkout scripts, so the step stops right after the choice.
        const result = spawnSync('/bin/bash', ['-c', script], {
          cwd: tmp,
          encoding: 'utf8',
          env: {
            PATH: `${tmp}${delimiter}${process.env.PATH}`,
            RUNNER_TEMP: tmp,
            RELEASE_VERSION: '1.2.3',
            GITHUB_REPOSITORY_OWNER: 'fixture',
            PUBLISH_NPM: publish,
            NPM_LOG: log,
          },
        });
        expect(result.stdout).toContain('packing this checkout against the released image');
        expect(existsSync(log) && readFileSync(log, 'utf8').includes('aideploy@1.2.3')).toBe(asks);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    },
  );

  it.each([0, 3])('keeps browser credentials out of the public log and the CLI exit status %i', (status) => {
    const tmp = mkdtempSync(join(tmpdir(), 'aideploy-e2e-redact-'));
    const cli = join(tmp, 'aideploy');
    try {
      writeFileSync(cli, `#!/bin/bash
echo '✔ Deploy adp-fixture complete.'
echo '  Browser sign-in: https://vm.example.ts.net/_aideploy/bootstrap?token=${dummy} (private via Tailscale HTTPS)'
echo '  Browser password: ${dummy}'
exit ${status}
`);
      chmodSync(cli, 0o755);
      const script = stepScript(
        'deploy-answer-destroy',
        'deploy from a clean directory with no workspace-local state',
      ).replaceAll('${{ matrix.runtime }}', 'openclaw');
      const result = spawnSync('/bin/bash', ['-c', script], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, RUNNER_TEMP: tmp, DEPLOY_ID: 'adp-fixture', RELEASE_CLI: cli },
      });
      expect(result.status).toBe(status);
      expect(result.stdout + result.stderr).not.toContain(dummy);
      expect(result.stdout).toBe(
        '✔ Deploy adp-fixture complete.\n' +
        '  Browser sign-in: https://vm.example.ts.net/_aideploy/bootstrap?token=[redacted] (private via Tailscale HTTPS)\n' +
        '  Browser password: [redacted]\n',
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('runs the runner-side OpenClaw client on the network that resolves the VM', () => {
    const deployJob = job('deploy-answer-destroy');
    expect(deployJob.match(/docker run /g)).toHaveLength(2);
    expect(deployJob.match(/docker run --rm --network host \\\n/g)).toHaveLength(2);
  });
});

describe('live E2E cleanup', () => {
  it('keeps cleanup eligible after an attempt fails or is cancelled', () => {
    const deployJob = job('deploy-answer-destroy');
    expect(deployJob).toContain(
      "if: always() && (steps.deploy.outcome == 'success' || steps.deploy.outcome == 'failure' || steps.deploy.outcome == 'cancelled')",
    );
    const haveHandle = "always() && steps.tailscale_handle.outputs.exists == 'true'";
    expect(deployJob).toContain(`if: ${haveHandle}\n        continue-on-error:`);
    expect(deployJob).toContain(`if: ${haveHandle} && steps.key_artifact.outcome != 'success'`);
    // One handle per runtime, replaced by a later attempt, so a partial re-run
    // can still revoke the key.
    const tailscaleHandle = 'tailscale-key-${{ matrix.runtime }}';
    expect(deployJob).toContain(`name: ${tailscaleHandle}\n`);
    expect(deployJob).toContain('overwrite: true');
    for (const name of ['provider-cleanup', 'revoke-tailscale-key']) {
      expect(job(name)).toContain('needs: [prepare, preflight, deploy-answer-destroy]');
      expect(job(name)).toContain(
        "if: always() && needs.preflight.result == 'success' && needs.deploy-answer-destroy.result != 'skipped'",
      );
    }
    const revokeJob = job('revoke-tailscale-key');
    expect(revokeJob).toContain(`ARTIFACT_NAME: ${tailscaleHandle}\n`);
    expect(revokeJob).toContain(`name: ${tailscaleHandle}\n`);
    expect(revokeJob.split("if: steps.cleanup_artifact.outputs.exists == 'true'\n")).toHaveLength(3);
  });

  it.each([['', 0], ['-1', 1]])('sweeps every attempt of the run (failing sweep: %s)', (failing, status) => {
    const tmp = mkdtempSync(join(tmpdir(), 'aideploy-e2e-sweep-'));
    const scripts = join(tmp, 'cli/scripts');
    const log = join(tmp, 'sweep.log');
    try {
      mkdirSync(scripts, { recursive: true });
      writeFileSync(
        join(scripts, 'digitalocean-e2e-cleanup.sh'),
        '#!/bin/bash\necho "$1" >> "$SWEEP_LOG"\n[[ -z "$FAILING" || "$1" != *"$FAILING" ]]\n',
      );
      chmodSync(join(scripts, 'digitalocean-e2e-cleanup.sh'), 0o755);
      const script = stepScript('provider-cleanup', 'exact-tag provider sweep and zero-billable-resource proof')
        .replaceAll('${{ matrix.runtime }}', 'openclaw')
        .replaceAll('${{ github.run_id }}', '42');
      const result = spawnSync('/bin/bash', ['-c', script], {
        cwd: tmp,
        env: { PATH: process.env.PATH, GITHUB_RUN_ATTEMPT: '3', SWEEP_LOG: log, FAILING: failing },
      });
      expect(readFileSync(log, 'utf8')).toBe(
        [1, 2, 3].map((attempt) => `adp-e2e-openclaw-42-${attempt}\n`).join(''),
      );
      expect(result.status).toBe(status);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('distinguishes the cleanup artifact from absence and lookup failures', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'aideploy-cleanup-artifact-'));
    const gh = join(tmp, 'gh');
    const output = join(tmp, 'output');
    const artifact = 'tailscale-key-hermes';
    try {
      writeFileSync(gh, `#!/bin/bash
[[ "$*" == 'api --method GET repos/fixture/repo/actions/runs/42/artifacts -f name=${artifact}' ]] || exit 64
[[ -n "$FIXTURE_RESPONSE" ]] || exit 1
printf '%s' "$FIXTURE_RESPONSE"
`);
      chmodSync(gh, 0o755);
      const lookup = (artifacts?: unknown[]) => {
        rmSync(output, { force: true });
        return spawnSync('/bin/bash', [join(root, 'cli/scripts/e2e-live-cleanup-artifact.sh'), artifact], {
          encoding: 'utf8',
          env: {
            PATH: `${tmp}${delimiter}${process.env.PATH}`,
            GITHUB_REPOSITORY: 'fixture/repo',
            GITHUB_RUN_ID: '42',
            GITHUB_OUTPUT: output,
            FIXTURE_RESPONSE: artifacts && JSON.stringify({ artifacts }),
          },
        });
      };
      expect(lookup([{ name: 'tailscale-key-openclaw', expired: false }]).status).toBe(0);
      expect(readFileSync(output, 'utf8')).toBe('exists=false\n');
      expect(lookup([{ name: artifact, expired: false }]).status).toBe(0);
      expect(readFileSync(output, 'utf8')).toBe('exists=true\n');
      expect(lookup([{ name: artifact, expired: true }]).status).not.toBe(0);
      expect(existsSync(output)).toBe(false);
      expect(lookup().status).not.toBe(0);
      expect(existsSync(output)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
