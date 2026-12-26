import { useSession } from '@/features/auth/session';

/**
 * A conta logada é a de demonstração (FE-148), dividida por quem recebe o acesso. O valor vem com a
 * sessão, então já está certo no primeiro desenho, sem outra busca.
 */
export const useIsDemo = () => useSession().user?.is_demo === true;
