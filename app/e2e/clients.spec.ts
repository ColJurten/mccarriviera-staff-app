import { test, expect } from './test';
import { button, field, clientId, clientSignIn } from './client-fixtures';
import { watchStorage, storageState, emptyStorage } from './auth-fixtures';

test('US-030–032: real client search, records, creation, duplicates and edits', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const layout = info.project.name;
  const fixture = `${layout}-${info.repeatEachIndex}`;
  const click = (name: string) => button(page, name).click();
  const fill = (name: string, value: string) => field(page, name).fill(value);
  const detail = page.getByTestId('client-detail').filter({ visible: true });
  const list = page.getByTestId('client-list').filter({ visible: true });
  const save = () => click('Enregistrer');
  const leaks: string[] = [];
  const writes: unknown[] = [];
  await watchStorage(page);
  page.on('console', (message) => {
    if (
      /a[ée]rolune|eloise|Lunaville|0600000065|test-lic|test-id|Fictidraft|@example\.test/i.test(
        message.text(),
      )
    )
      leaks.push(message.type());
  });
  page.on('request', (request) => {
    if (
      ['POST', 'PATCH'].includes(request.method()) &&
      new URL(request.url()).pathname.startsWith('/api/clients')
    )
      writes.push(request.postDataJSON());
  });
  await clientSignIn(page, layout, info.repeatEachIndex);
  await click('Ajouter');
  await click('Nouveau client');
  await expect(page).toHaveURL(/\/clients\/new$/);
  const minimal = 'Fictidraft ' + fixture;
  await fill('Nom', minimal);
  await fill('Date de naissance', '01/01/2999');
  await save();
  await expect(
    page.getByText('La date de naissance ne peut pas être dans le futur.'),
  ).toBeVisible();
  expect(writes).toHaveLength(0);
  await fill('Date de naissance', '');
  await save();
  await expect(detail.getByText(minimal, { exact: true })).toBeVisible();
  expect(writes).toEqual([{ lastName: minimal, confirmDuplicates: false }]);
  const missing = detail.getByTestId('client-missing');
  for (const label of [
    'À compléter avant un départ',
    'Prénom',
    'Rue',
    'Code postal',
    'Ville',
    'Numéro de permis',
    'Date de naissance',
    'Numéro de pièce d’identité',
  ])
    await expect(missing.getByText(label, { exact: true })).toBeVisible();
  await expect(detail.getByText('—', { exact: true }).first()).toBeVisible();
  await click('Modifier');
  await expect(field(page, 'Nom')).toHaveValue(minimal);
  await expect(page.getByText(/Les contrats signés conservent/)).toBeVisible();
  const required = {
    Prénom: 'Nova',
    Rue: '1 rue Fictive',
    'Code postal': '00000',
    Ville: 'Lunaville',
    'Numéro de permis': 'NEW-' + fixture,
    'Date de naissance': '01/01/1990',
    'Numéro de pièce d’identité': 'DOC-' + fixture,
  };
  for (const [label, value] of Object.entries(required))
    await fill(label, value);
  await save();
  await expect(detail.getByText('Nova', { exact: true })).toBeVisible();
  await expect(missing).toHaveCount(0);
  expect(writes.at(-1)).toEqual({
    firstName: 'Nova',
    street: '1 rue Fictive',
    postcode: '00000',
    city: 'Lunaville',
    licenceNumber: 'NEW-' + fixture,
    birthDate: '1990-01-01',
    idDocNumber: 'DOC-' + fixture,
  });
  await click('Modifier');
  await fill('Rue', '');
  await fill('Ville', 'Solbourg');
  await save();
  await expect(missing.getByText('Rue', { exact: true })).toBeVisible();
  await expect(detail.getByText('Solbourg', { exact: true })).toBeVisible();
  expect(writes.at(-1)).toEqual({ street: null, city: 'Solbourg' });
  await page.getByRole('link', { name: 'Revenir à la liste' }).click();
  // Measure only once the list screen has replaced the record screen: on a
  // phone the outgoing record screen briefly keeps its own title row.
  await expect(page).toHaveURL(/\/clients$/);
  await expect(list).toBeVisible();
  const title = page
    .getByRole('heading', { name: 'Clients', exact: true })
    .filter({ visible: true });
  const add = button(page, 'Nouveau client').filter({ visible: true });
  await expect(add).toBeVisible();
  await expect(title).toBeVisible();
  const a = (await add.boundingBox())!,
    t = (await title.boundingBox())!;
  expect(a.width).toBeLessThan(230);
  expect(a.x).toBeGreaterThanOrEqual(t.x + t.width);
  expect(Math.abs(a.y + a.height / 2 - t.y - t.height / 2)).toBeLessThan(5);
  await expect(list.getByRole('link').first()).toContainText('AÉROLUNE Éloïse');
  await click('Page suivante');
  await expect(list.getByText('ZPAGINATION27')).toBeVisible();
  await click('Page précédente');
  await expect(list.getByTestId('client-row-' + clientId)).toBeVisible();
  const search = async (value: string, total: number) => {
    const response = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/clients' &&
        new URL(r.url()).searchParams.get('search') === value,
    );
    await fill('Rechercher un client', value);
    const result = await response;
    expect(result.status()).toBe(200);
    expect(await result.json()).toMatchObject({ total, page: 1 });
    await expect(page).toHaveURL(/\/clients$/);
  };
  await expect(field(page, 'Rechercher un client')).toHaveAttribute(
    'autocomplete',
    'off',
  );
  for (const query of ['eloise aerolune', 'aerolune eloise']) {
    await search(query, 2);
    await expect(
      list.getByText('AÉROLUNE Éloïse', { exact: true }),
    ).toHaveCount(2);
    await expect(list.getByText('01/01/1990 · Lunaville')).toBeVisible();
    await expect(list.getByText('06/05/1984 · Solbourg')).toBeVisible();
  }
  for (const query of ['06 00 00 00 65', 'test lic 301', 'test id 301']) {
    await search(query, 1);
    await expect(list.getByRole('link')).toHaveCount(1);
    await expect(list.getByTestId('client-row-' + clientId)).toBeVisible();
  }
  await list.getByRole('link').click();
  await expect(detail.getByText('TEST-LIC-301')).toBeVisible();
  await expect(list).toHaveCount(layout === 'laptop' ? 1 : 0);
  if (layout === 'laptop')
    expect((await list.boundingBox())!.x).toBeLessThan(
      (await detail.boundingBox())!.x,
    );
  await page.getByRole('link', { name: 'Revenir à la liste' }).click();
  // The wide record also has a search field; wait for its replacement before typing.
  await expect(page).toHaveURL(/\/clients$/);
  await expect(list).toBeVisible();
  await search('AbsentSynthetic65', 0);
  await expect(
    list.getByText('Aucun client ne correspond à votre recherche.'),
  ).toBeVisible();
  await list.getByRole('link', { name: 'Nouveau client' }).click();
  const full = 'Cosmofictif ' + fixture;
  const fields = {
    ...required,
    Nom: full,
    'Lieu ou pays de naissance': 'Lune',
    'E-mail': fixture + '@example.test',
    Téléphone: '0600000077',
    Complément: 'Bloc Z',
    Région: 'Orbite',
    Pays: 'Astérie',
    'Adresse locale': '2 rue Exemple',
    'Téléphone local': '0600000078',
    'Numéro de permis': 'FULL-' + fixture,
    'Permis délivré le': '02/03/2010',
    'Permis expire le': '04/05/2040',
    'Numéro de pièce d’identité': 'FULLDOC-' + fixture,
    'Pays de la pièce d’identité': 'Galaxie',
    'Pièce d’identité délivrée le': '06/07/2020',
    'Pièce d’identité expire le': '08/09/2030',
  };
  await click('Mme');
  await click('Passeport');
  for (const [label, value] of Object.entries(fields)) {
    const input = field(page, label);
    await expect(input).toHaveAttribute('autocomplete', 'off');
    const mode = value.includes('/')
      ? 'numeric'
      : label.startsWith('Téléphone')
        ? 'tel'
        : label === 'E-mail'
          ? 'email'
          : 'text';
    await expect(input).toHaveAttribute('inputmode', mode);
    if (mode === 'numeric') {
      await input.pressSequentially(value.replaceAll('/', ''));
      await expect(input).toHaveValue(value);
    } else await input.fill(value);
  }
  await save();
  await expect(detail.getByText(full, { exact: true })).toBeVisible();
  expect(writes.at(-1)).toMatchObject({
    title: 'mme',
    idDocType: 'passport',
    birthDate: '1990-01-01',
    licenceIssuedOn: '2010-03-02',
    licenceExpiresOn: '2040-05-04',
    idDocIssuedOn: '2020-07-06',
    idDocExpiresOn: '2030-09-08',
  });
  for (const value of [
    'Identité',
    'Coordonnées',
    'Adresse',
    'Adresse locale',
    'Permis',
    'Pièce d’identité',
    'Documents',
    'Historique des locations',
    'Aucun document pour le moment.',
    'Aucune location pour le moment.',
    'Mme',
    'Passeport',
    ...Object.values(fields),
  ]) {
    await expect(
      detail
        .getByText(
          value === '01/01/1990'
            ? value + ' · ' + (new Date().getUTCFullYear() - 1990) + ' ans'
            : value,
          { exact: true },
        )
        .first(),
    ).toBeVisible();
  }
  await expect(missing).toHaveCount(0);
  await click('Modifier');
  const birthDate = field(page, 'Date de naissance');
  await expect(birthDate).toHaveValue('01/01/1990');
  await birthDate.fill('');
  await birthDate.pressSequentially('02021991');
  await expect(birthDate).toHaveValue('02/02/1991');
  await save();
  await expect(detail.getByText(/^02\/02\/1991/)).toBeVisible();
  expect(writes.at(-1)).toEqual({ birthDate: '1991-02-02' });
  await click('Modifier');
  await expect(birthDate).toHaveValue('02/02/1991');
  await birthDate.fill('');
  await save();
  await expect(
    missing.getByText('Date de naissance', { exact: true }),
  ).toBeVisible();
  expect(writes.at(-1)).toEqual({ birthDate: null });
  await click('Nouveau client');
  await fill('Nom', minimal);
  await fill('Numéro de permis', 'test lic 301');
  await save();
  const modal = page.getByTestId('client-duplicates-scrim');
  await expect(modal.getByText('AÉROLUNE Éloïse')).toBeVisible();
  await expect(modal.getByText('01/01/1990 · Lunaville')).toBeVisible();
  await click('Revenir au formulaire');
  await expect(field(page, 'Nom')).toHaveValue(minimal);
  await save();
  await click('Ouvrir cette fiche');
  await click('Conserver la saisie');
  await expect(modal.getByText('AÉROLUNE Éloïse')).toBeVisible();
  await expect(modal.getByText('01/01/1990 · Lunaville')).toBeVisible();
  await click('Revenir au formulaire');
  await expect(modal).toHaveCount(0);
  await expect(field(page, 'Nom')).toHaveValue(minimal);
  await expect(field(page, 'Numéro de permis')).toHaveValue('test lic 301');
  await save();
  await click('Ouvrir cette fiche');
  await click('Abandonner et ouvrir la fiche');
  await expect(page).toHaveURL(new RegExp('/clients/' + clientId + '$'));
  await expect(detail.getByText('TEST-LIC-301')).toBeVisible();
  await click('Nouveau client');
  await fill('Nom', 'Copie ' + fixture);
  await fill('Numéro de permis', 'FULL-' + fixture);
  await save();
  await click('Créer quand même');
  await expect(
    detail.getByText('Copie ' + fixture, { exact: true }),
  ).toBeVisible();
  expect(writes.at(-1)).toEqual({
    lastName: 'Copie ' + fixture,
    licenceNumber: 'FULL-' + fixture,
    confirmDuplicates: true,
  });
  expect(leaks).toEqual([]);
  expect(await storageState(page)).toEqual(emptyStorage);
});
