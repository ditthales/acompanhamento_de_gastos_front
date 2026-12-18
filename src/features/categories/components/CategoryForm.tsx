import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  ColorInput,
  Group,
  Input,
  NativeSelect,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  TextInput,
} from '@mantine/core';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { applyFieldErrors, errorMessage, type ErrorMessageOverrides } from '@/api/errors';
import { CategoryChip } from '@/components/CategoryChip';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { colorOrNeutral, readableTextColor } from '@/lib/color';
import { useCreateCategory, useUpdateCategory } from '../hooks/useCategories';
import {
  CATEGORY_SCOPES,
  CATEGORY_SWATCHES,
  categoryChanges,
  categoryFormDefaults,
  categoryFormSchema,
  toCategoryFields,
  type CategoryFormData,
  type CategoryFormValues,
} from '../schemas';
import type { Category } from '../types';
import classes from './CategoryForm.module.css';

/** Mensagens por campo dos erros desta tela (BE-036 e BE-037). */
export const categoryErrors: ErrorMessageOverrides = {
  codes: { DUPLICATE_CODE: t('categories.errors.DUPLICATE_CODE') },
  issues: {
    max_depth: t('categories.errors.max_depth'),
    scope_in_use: t('categories.errors.scope_in_use'),
    archived_reference: t('categories.errors.archived_reference'),
  },
};

/** Categorias que podem ser pai de `self`: ativas, principais (sem pai) e diferentes dela. */
export function parentOptions(all: Category[], self?: Category | null): Category[] {
  return all
    .filter((c) => c.parent_id === null && c.archived_at === null && c.id !== self?.id)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'pt-BR'));
}

/** Posição de uma categoria nova: depois das irmãs (o servidor ordena por `sort_order`). */
export function nextSortOrder(all: Category[], parentId: string | null): number {
  const siblings = all.filter((c) => c.parent_id === parentId && c.archived_at === null);
  return siblings.reduce((max, c) => Math.max(max, c.sort_order), -1) + 1;
}

export interface CategoryFormProps {
  /** Categoria a editar; sem ela, cria uma nova. */
  category?: Category | null;
  /** Todas as categorias, para o seletor de pai e a cor herdada. */
  all: Category[];
  onDone: () => void;
}

/**
 * Formulário de categoria (FE-021): nome, código (em maiúsculas ao digitar), onde é usada, pai e
 * cor, com a prévia do chip. Criar manda `POST`; editar manda `PATCH` só com o que mudou.
 */
export function CategoryForm({ category, all, onDone }: CategoryFormProps) {
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const [formError, setFormError] = useState<string | null>(null);

  const byId = new Map(all.map((c) => [c.id, c]));
  const currentParent = category?.parent_id ? byId.get(category.parent_id) : undefined;
  const parents = parentOptions(all, category);
  // Quem tem subcategorias (mesmo arquivadas) não pode virar subcategoria (BE-037, max_depth).
  const hasChildren = !!category && all.some((c) => c.parent_id === category.id);

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<CategoryFormValues, unknown, CategoryFormData>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: categoryFormDefaults(category, currentParent),
  });
  const [name, code, parentId, inherit, color] = useWatch({
    control,
    name: ['name', 'code', 'parent_id', 'inherit_color', 'color'],
  });
  const parent = parentId ? byId.get(parentId) : undefined;
  const usesParentColor = !!parent && inherit;
  const previewColor = usesParentColor ? (parent.color ?? null) : color || null;

  /** Ao deixar de herdar, a cor começa na do pai, para não virar cinza sem querer. */
  const startFromParentColor = (from: Category | undefined) => {
    if (from?.color && getValues('color') === '') {
      setValue('color', from.color.toUpperCase());
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (category) {
        const body = categoryChanges(category, currentParent, values);
        if (Object.keys(body).length > 0) await update.mutateAsync({ id: category.id, body });
        toast.success(t('categories.saved', { name: values.name }));
      } else {
        const fields = toCategoryFields(values);
        await create.mutateAsync({
          ...fields,
          sort_order: nextSortOrder(all, fields.parent_id),
        });
        toast.success(t('categories.created', { name: values.name }));
      }
      onDone();
    } catch (error) {
      const applied = applyFieldErrors<keyof CategoryFormValues>(error, setError, categoryErrors);
      if (applied === 0) setFormError(errorMessage(error, categoryErrors));
    }
  });

  const title = category
    ? t('categories.editTitle', { name: category.name })
    : t('categories.newTitle');

  return (
    <form noValidate aria-label={title} onSubmit={(event) => void onSubmit(event)}>
      <Stack gap="md">
        {formError && (
          <Alert color="red" role="alert">
            {formError}
          </Alert>
        )}

        <section className={classes.preview} aria-label={t('categories.preview')}>
          <Text size="xs" c="dimmed" aria-hidden="true">
            {t('categories.preview')}
          </Text>
          <Group gap="sm" wrap="nowrap">
            <span
              className={classes.cell}
              style={{
                backgroundColor: colorOrNeutral(previewColor),
                color: readableTextColor(colorOrNeutral(previewColor)),
              }}
              aria-hidden="true"
            >
              {code.toUpperCase()}
            </span>
            <CategoryChip
              data-testid="category-preview"
              category={{
                code: code ? code.toUpperCase() : null,
                name: name.trim() || t('categories.previewName'),
                color: previewColor,
              }}
            />
          </Group>
          <Text size="xs" c="dimmed">
            {parent ? `${parent.name} › ${name.trim() || '…'}` : t('categories.previewHint')}
          </Text>
        </section>

        <TextInput
          label={t('categories.fields.name')}
          required
          maxLength={40}
          data-autofocus
          error={errors.name?.message}
          {...register('name')}
        />

        <Controller
          control={control}
          name="code"
          render={({ field }) => (
            <TextInput
              label={t('categories.fields.code')}
              description={t('categories.fields.codeHint')}
              maxLength={8}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              classNames={{ input: classes.codeInput }}
              value={field.value}
              onChange={(event) => field.onChange(event.currentTarget.value.toUpperCase())}
              onBlur={field.onBlur}
              name={field.name}
              ref={field.ref}
              error={errors.code?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="scope"
          render={({ field }) => (
            <Input.Wrapper
              label={t('categories.fields.scope')}
              labelElement="div"
              error={errors.scope?.message}
            >
              <SegmentedControl
                fullWidth
                name={field.name}
                value={field.value}
                onChange={field.onChange}
                data={CATEGORY_SCOPES.map((s) => ({
                  value: s,
                  label: t(`categories.scopeShort.${s}`),
                }))}
              />
            </Input.Wrapper>
          )}
        />

        <NativeSelect
          label={t('categories.fields.parent')}
          description={
            hasChildren ? t('categories.fields.parentLocked') : t('categories.fields.parentHint')
          }
          disabled={hasChildren}
          data={[
            { value: '', label: t('categories.fields.parentNone') },
            ...parents.map((p) => ({
              value: p.id,
              label: p.code ? `${p.name} (${p.code})` : p.name,
            })),
          ]}
          error={errors.parent_id?.message}
          {...register('parent_id', {
            onChange: (event: { target: { value: string } }) => {
              if (event.target.value === '' && getValues('inherit_color')) {
                startFromParentColor(parent);
              }
            },
          })}
        />

        {parent && (
          <Controller
            control={control}
            name="inherit_color"
            render={({ field }) => (
              <Switch
                label={t('categories.fields.inheritColor', { name: parent.name })}
                checked={field.value}
                onChange={(event) => {
                  const on = event.currentTarget.checked;
                  if (!on) startFromParentColor(parent);
                  field.onChange(on);
                }}
              />
            )}
          />
        )}

        {!usesParentColor && (
          <Controller
            control={control}
            name="color"
            render={({ field }) => (
              <ColorInput
                label={t('categories.fields.color')}
                description={t('categories.fields.colorHint')}
                format="hex"
                swatches={CATEGORY_SWATCHES}
                swatchesPerRow={6}
                withEyeDropper={false}
                placeholder="#RRGGBB"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
                error={errors.color?.message}
              />
            )}
          />
        )}

        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onDone}>
            {t('actions.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending || update.isPending}>
            {t('registry.save')}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
