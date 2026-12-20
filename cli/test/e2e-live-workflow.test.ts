import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

describe('live E2E cleanup', () => {
  it('keeps cleanup eligible after an attempt fails or is cancelled', () => {
    const deployJob = job('deploy-answer-destroy');
    expect(deployJob).toContain(
      "if: always() && (steps.deploy.outcome == 'success' || steps.deploy.outcome == 'failure' || steps.deploy.outcome == 'cancelled')",
    );
    const haveHandle = "always() && steps.tailscale_handle.outputs.exists == 'true'";
    expect(deployJob).toContain(`if: ${haveHandle}\n        continue-on-error:`);
    expect(deployJob).toContain(`if: ${haveHandle} && steps.key_artifact.outcome != 'success'`);
    const deploymentMarker = 'digitalocean-attempt-${{ github.run_attempt }}-${{ matrix.runtime }}';
    const tailscaleHandle = 'tailscale-key-${{ github.run_attempt }}-${{ matrix.runtime }}';
    expect(deployJob.indexOf(`name: ${deploymentMarker}`)).toBeGreaterThan(-1);
    expect(deployJob.indexOf(`name: ${deploymentMarker}`)).toBeLessThan(deployJob.indexOf('id: deploy'));
    expect(deployJob).toContain(`name: ${tailscaleHandle}`);
    for (const [name, artifact, gatedSteps] of [
      ['provider-cleanup', deploymentMarker, 1],
      ['revoke-tailscale-key', tailscaleHandle, 2],
    ] as const) {
      const cleanupJob = job(name);
      expect(cleanupJob).toContain('needs: [prepare, preflight, deploy-answer-destroy]');
      expect(cleanupJob).toContain(
        "if: always() && needs.preflight.result == 'success' && needs.deploy-answer-destroy.result != 'skipped'",
      );
      expect(cleanupJob).toContain(`ARTIFACT_NAME: ${artifact}`);
      expect(cleanupJob.match(/if: steps.cleanup_artifact.outputs.exists == 'true'/g)).toHaveLength(gatedSteps);
    }
  });

  it('distinguishes a current-attempt artifact from absence and lookup failures', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'aideploy-cleanup-artifact-'));
    const gh = join(tmp, 'gh');
    const output = join(tmp, 'output');
    const artifact = 'tailscale-key-2-hermes';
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
      expect(lookup([{ name: 'tailscale-key-1-hermes', expired: false }]).status).toBe(0);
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
