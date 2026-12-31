import { Toast } from 'radix-ui'
import { Button, IconButton } from '@radix-ui/themes'
import { Cross2Icon } from '@radix-ui/react-icons'
import { useStore } from '../store/createStore'
import { dismiss, toasts } from '../store/toasts'

export function Toasts() {
  const items = useStore(toasts, state => state.items)
  return (
    <Toast.Provider label="Aviso" swipeDirection="right">
      {items.map(({ id, tone, text, action }) => (
        <Toast.Root key={id} className="toast" data-tone={tone} type={tone === 'error' ? 'foreground' : 'background'} duration={tone === 'error' ? 10_000 : 6_000} onOpenChange={open => { if (!open) dismiss(id) }}>
          <Toast.Description>{text}</Toast.Description>
          {action && <Toast.Action asChild altText={action.label}><Button size="1" variant="soft" onClick={action.run}>{action.label}</Button></Toast.Action>}
          <Toast.Close asChild><IconButton size="1" variant="ghost" color="gray" aria-label="Fechar aviso"><Cross2Icon /></IconButton></Toast.Close>
        </Toast.Root>
      ))}
      <Toast.Viewport className="toasts" />
    </Toast.Provider>
  )
}
