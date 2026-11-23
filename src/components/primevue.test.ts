import { createSSRApp, h } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { expect, it } from 'vitest'
import PrimeVue from 'primevue/config'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'

it('renderiza os controles existentes com PrimeVue 4 em modo unstyled', async () => {
  const app = createSSRApp({ render: () => h('form', [
    h(InputText, { id: 'token', type: 'password', modelValue: '', placeholder: 'github_pat_…' }),
    h(Button, { type: 'submit', label: 'Conectar', class: 'primary', disabled: true }),
  ]) })
  app.use(PrimeVue, { unstyled: true })
  const html = await renderToString(app)
  expect(html).toContain('type="password"')
  expect(html).toContain('id="token"')
  expect(html).toContain('Conectar')
  expect(html).toContain('disabled')
  expect(html).toContain('primary')
  expect(html).not.toContain('p-button p-component')
})
