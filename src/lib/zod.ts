import { z } from 'zod';

// O Zod compila os schemas com `new Function`, que a Content-Security-Policy de produção proíbe
// (FE-110). Ele funciona sem isso, mas a tentativa apareceria como erro no console. Precisa valer
// antes de qualquer schema existir: por isso todos importam o `z` daqui, e não de 'zod'.
z.config({ jitless: true });

export { z };
