import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';

/**
 * Primitivos visuais da Koema. Existem porque as 22 views repetiam à mão o mesmo
 * cabeçalho / vazio / chip — e divergiam. Alterar aqui muda o app inteiro.
 */

/** Cabeçalho de view: padrão que 8 views já escreviam idêntico (h2 3xl light + gap-3). */
export const PageHeader = ({ title, subtitle, actions }: {
    icon?: LucideIcon;
    title: string;
    subtitle?: string;
    actions?: ReactNode;
}) => (
    <div className="flex items-start justify-between gap-4 mb-6">
        <div>
            {/* v2: o título da tela mora na casca (App.tsx); aqui fica só para leitor de tela */}
            <h2 className="sr-only">{title}</h2>
            {subtitle && <p className="text-koema-muted text-k-sm">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
);

/** Estado vazio honesto: diz o que falta e o que fazer, não só "nada aqui". */
export const EmptyState = ({ icon: Icon, title, hint, action }: {
    icon?: LucideIcon;
    title: string;
    hint?: string;
    action?: ReactNode;
}) => (
    <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col items-center justify-center text-center py-16 px-8"
    >
        {Icon && (
            <div className="w-14 h-14 rounded-2xl bg-koema-accent/10 border border-koema-accent/20 flex items-center justify-center mb-4">
                <Icon size={24} className="text-koema-accent" />
            </div>
        )}
        <h3 className="text-koema-text mb-1">{title}</h3>
        {hint && <p className="text-koema-muted text-sm max-w-sm">{hint}</p>}
        {action && <div className="mt-5">{action}</div>}
    </motion.div>
);

type Tone = 'ok' | 'warn' | 'danger' | 'accent' | 'muted';

const TONE: Record<Tone, string> = {
    ok: 'text-koema-ok border-koema-ok/30 bg-koema-ok/10',
    warn: 'text-koema-warn border-koema-warn/30 bg-koema-warn/10',
    danger: 'text-koema-danger border-koema-danger/30 bg-koema-danger/10',
    accent: 'text-koema-accent border-koema-accent/30 bg-koema-accent/10',
    muted: 'text-koema-muted border-koema-line/15 bg-koema-line/[0.04]',
};

export const Badge = ({ tone = 'muted', dot, children }: {
    tone?: Tone;
    dot?: boolean;
    children: ReactNode;
}) => (
    <span className={`k-badge ${TONE[tone]}`}>
        {dot && <span className="w-1.5 h-1.5 rounded-full bg-current" />}
        {children}
    </span>
);

/** Placeholder de carregamento — usado no Suspense das views lazy. */
export const Skeleton = ({ className = '' }: { className?: string }) => (
    <div className={`k-skeleton ${className}`} />
);

export const ViewSkeleton = () => (
    <div className="p-8 space-y-6">
        <div className="space-y-2">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-80" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-64" />
    </div>
);
