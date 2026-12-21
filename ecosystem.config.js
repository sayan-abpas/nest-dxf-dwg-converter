// PM2 process file:  pm2 start ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'dxf-dwg-converter',
      script: 'dist/main.js',
      cwd: __dirname,
      // Must stay at 1: job locks and work queues live in this process.
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      // Large drawings use up to ~1 GB each while being read; this only catches leaks.
      max_memory_restart: '4G',
      kill_timeout: 15000,
      env: { NODE_ENV: 'production' },
    },
  ],
};
