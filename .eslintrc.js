module.exports = {
  root: true,
  env: { node: true, es2022: true },
  extends: ['airbnb-base', 'prettier'],
  plugins: ['prettier'],
  parserOptions: { ecmaVersion: 2022, sourceType: 'script' },
  rules: {
    'prettier/prettier': 'error',
    'no-underscore-dangle': ['error', { allow: ['_id'] }],
    // Duyệt đăng ký / xử lý file phải chạy tuần tự.
    'no-await-in-loop': 'off',
    'no-restricted-syntax': [
      'error',
      'ForInStatement',
      'LabeledStatement',
      'WithStatement',
    ],
  },
  overrides: [
    {
      files: ['scripts/**/*.js', 'tests/**/*.js', 'src/index.js'],
      rules: {
        'no-console': 'off',
        'import/no-extraneous-dependencies': 'off',
      },
    },
  ],
};
