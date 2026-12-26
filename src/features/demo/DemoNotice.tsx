import { Anchor, Stack, Text } from '@mantine/core';
import { Link } from 'react-router';
import { t } from '@/i18n/pt-BR';

/** No lugar do que a conta de demonstração não muda (FE-148; quem recusa é a API, BE-193). */
export function DemoNotice({ homeLink = false }: { homeLink?: boolean }) {
  if (!homeLink) return <Text>{t('demo.locked')}</Text>;
  return (
    <Stack gap="md" align="flex-start">
      <Text>{t('demo.locked')}</Text>
      <Anchor component={Link} to="/">
        {t('demo.home')}
      </Anchor>
    </Stack>
  );
}
