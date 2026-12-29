import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'

/**
 * 轻量 lint：只做"明显错误 + 未使用变量"级别的保护（recommended），
 * 不引入格式化风格规则（避免与既有代码风格大面积冲突，格式化交给编辑器/Prettier）。
 * 设计/测试脚本（design/*.mts）与构建产物不参与。
 */
export default tseslint.config(
  {
    ignores: ['node_modules/**', 'src-ztools/dist/**', 'design/**', 'src-ztools/logo/**']
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['src/**/*.{ts,vue}', 'src-ztools/preload/**/*.js', 'vite.config.js'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node, __APP_VERSION__: 'readonly', __BUILD_STAMP__: 'readonly' },
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
        sourceType: 'module'
      }
    },
    rules: {
      // 宿主 API 是弱类型 any，项目有意保留（计划 §WP7：允许 any 以控范围）
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Vue 模板排版类规则与既有代码风格冲突，交给编辑器
      'vue/multi-word-component-names': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-indent': 'off',
      'vue/html-self-closing': 'off',
      'vue/html-closing-bracket-newline': 'off',
      'vue/first-attribute-linebreak': 'off',
      'vue/attributes-order': 'off'
    }
  },
  {
    // preload 是 CommonJS 脚本（Electron 非沙箱环境）：require 是唯一模块方式
    files: ['src-ztools/preload/**/*.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off', 'no-undef': 'off' }
  }
)
