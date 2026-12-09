import { accionSignIn, accionSignOut } from './botones-actions'
import { BtnAuth } from '@/components/ui/btn-auth'
import { BtnAuthEnviar } from '@/components/ui/btn-auth-enviar'
import { Icon } from '@iconify/react/dist/iconify.js'

export function SignIn({ redirectTo }: { redirectTo: string }) {
  return (
    <form action={accionSignIn.bind(null, redirectTo)}>
      <BtnAuthEnviar>Conectarse con Google</BtnAuthEnviar>
    </form>
  )
}

export function SignOut() {
  return (
    <form action={accionSignOut}>
      <BtnAuth className="hidden sm:flex justify-items-end" type="submit">
        <Icon className='w-6 h-6' icon={"hugeicons:logout-01"}/>
      </BtnAuth>

      <button className="flex sm:hidden" type="submit">
        <Icon className='w-6 h-6' icon={"hugeicons:logout-01"}/>
      </button>
    </form>
  )
}
