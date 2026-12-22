import { jest } from '@jest/globals';

jest.unstable_mockModule('../src/deploy.js', () => ({
  up: jest.fn(async () => ({
    deployId: 'adp-fixture',
    tailscaleHostname: 'aideploy-adp-fixture',
    accessFile: '/tmp/access.json',
    resumed: false,
  })),
  execPrivate: jest.fn(),
  loadManifest: jest.fn(),
}));

const { main, selfCommand } = await import('../src/index.js');

const credentials = {
  DIGITALOCEAN_TOKEN: `dop_v1_${'a'.repeat(64)}`,
  AIDEPLOY_AI_PROVIDER: 'openai',
  AIDEPLOY_AI_KEY: 'x'.repeat(24),
  AIDEPLOY_TG_TOKEN: `${'0'.repeat(9)}:${'A'.repeat(35)}`,
  AIDEPLOY_TG_USER_ID: '123456789',
  AIDEPLOY_TS_KEY: 'tskey-auth-placeholder',
};

describe('printed teardown command', () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
    jest.restoreAllMocks();
  });

  it('runs the CLI that deployed, not the unpublished npm package', async () => {
    Object.assign(process.env, credentials);
    const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    jest.spyOn(process.stderr, 'write').mockImplementation(() => true);

    await expect(main(['up', '--no-telemetry'])).resolves.toBe(0);

    const output = stdout.mock.calls.flat().join('');
    expect(output).toMatch(/Teardown: node .*cli\/src\/index\.ts'? down adp-fixture\n/);
    expect(output).not.toContain('npx aideploy');
  });

  it('quotes an install path that a shell would otherwise split or expand', () => {
    expect(selfCommand('down adp-fixture', '/opt/aideploy/cli/dist/index.js')).toBe(
      'node /opt/aideploy/cli/dist/index.js down adp-fixture'
    );
    expect(selfCommand('down adp-fixture', "/home/a b/it's $HOME/index.js")).toBe(
      `node '/home/a b/it'\\''s $HOME/index.js' down adp-fixture`
    );
  });
});
