import * as React from 'react';
import { Check, Download, EllipsisVertical, Share, Smartphone, X } from 'lucide-react';
import { useInstall, type Platform } from '@/lib/pwa';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle, Inset } from '@/components/ui/card';
import { useToast } from '@/components/ui/toast';

/** Fase 18: instalar CuentaClara en el celular o el computador (docs/18-app-en-el-celular.md). */

const HIDDEN_KEY = 'cuentaclara-instalar-oculto';

function readHidden() {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** Pasos para instalarla a mano en cada sistema (cuando el navegador no ofrece el botón). */
function Steps({ platform }: { platform: Platform }) {
  if (platform === 'ios') {
    return (
      <>
        En <b>Safari</b>, toca <Share className="inline size-4 align-[-3px]" role="img" aria-label="Compartir" /> <b>Compartir</b> y luego <b>«Agregar a inicio»</b>.
      </>
    );
  }
  if (platform === 'android') {
    return (
      <>
        Abre el menú <EllipsisVertical className="inline size-4 align-[-3px]" role="img" aria-label="de tres puntos" /> del navegador y toca <b>«Instalar app»</b> o{' '}
        <b>«Agregar a la pantalla principal»</b>.
      </>
    );
  }
  return (
    <>
      En <b>Chrome</b> o <b>Edge</b>, haz clic en el ícono de instalar <Download className="inline size-4 align-[-3px]" aria-hidden="true" /> al final de la barra de
      direcciones.
    </>
  );
}

function useInstallAction() {
  const install = useInstall();
  const toast = useToast();
  const run = async () => {
    if (await install.install()) toast('Listo: CuentaClara quedó en tu pantalla de inicio');
  };
  return { ...install, run };
}

/** Invitación en el Dashboard, solo en el celular y mientras no esté instalada. «Ahora no» la oculta en este navegador. */
export function InstallBanner() {
  const install = useInstallAction();
  const [hidden, setHidden] = React.useState(readHidden);
  if (hidden || install.installed || install.platform === 'desktop') return null;
  const hide = () => {
    try {
      localStorage.setItem(HIDDEN_KEY, '1');
    } catch {
      /* sin almacenamiento: se oculta solo en esta visita */
    }
    setHidden(true);
  };
  return (
    <section aria-labelledby="instalar-titulo" className="relative mb-5 flex items-start gap-3 rounded-[22px] border border-positive/40 bg-positive/10 p-4 pr-12">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-foreground text-background" aria-hidden="true">
        <Smartphone className="size-5" />
      </span>
      <div className="min-w-0 text-sm">
        <h2 id="instalar-titulo" className="font-semibold tracking-[-0.01em]">
          Ten CuentaClara en tu celular
        </h2>
        <p className="mt-0.5 text-muted-foreground">Queda con su ícono en la pantalla de inicio y abre como una app. Gratis y sin Play Store.</p>
        {install.canPrompt ? (
          <Button size="sm" className="mt-3" onClick={install.run}>
            <Download /> Instalar
          </Button>
        ) : (
          <p className="mt-2">
            <Steps platform={install.platform} />
          </p>
        )}
      </div>
      <Button variant="ghost" size="icon" className="absolute right-2 top-2 rounded-full" aria-label="Ahora no" title="Ahora no" onClick={hide}>
        <X />
      </Button>
    </section>
  );
}

/** Tarjeta de Configuración: siempre visible, con los pasos de cada sistema. */
export function InstallCard() {
  const install = useInstallAction();
  const order: Platform[] = [install.platform, ...(['android', 'ios', 'desktop'] as Platform[]).filter((p) => p !== install.platform)];
  const names: Record<Platform, string> = { android: 'Android', ios: 'iPhone y iPad', desktop: 'Computador' };
  return (
    <Card>
      <CardTitle>CuentaClara en tu celular</CardTitle>
      <CardDescription>
        Instálala y queda con su ícono en la pantalla de inicio, como cualquier app. Es gratis, no pasa por la tienda de apps y tus datos siguen guardados en el
        servidor: los ves igual en el celular y en el computador.
      </CardDescription>
      {install.installed ? (
        <p className="mt-4 flex items-center gap-2 text-sm font-medium">
          <Check className="size-4 text-positive-ink" aria-hidden="true" /> Ya la tienes instalada en este dispositivo.
        </p>
      ) : (
        install.canPrompt && (
          <Button className="mt-4" onClick={install.run}>
            <Download /> Instalar CuentaClara
          </Button>
        )
      )}
      <ul className="mt-4 grid gap-2">
        {order.map((p) => (
          <li key={p}>
            <Inset className="px-4 py-3 text-sm">
              <div className="font-medium">{names[p]}</div>
              <p className="mt-0.5 text-muted-foreground">
                <Steps platform={p} />
              </p>
            </Inset>
          </li>
        ))}
      </ul>
      {install.platform !== 'ios' && (
        <p className="mt-3 text-xs text-muted-foreground">En Android, deja presionado el ícono de CuentaClara para anotar un gasto o un ingreso sin pasar por el inicio.</p>
      )}
    </Card>
  );
}
