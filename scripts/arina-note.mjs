// Пасхалка от Арины висит до «Спасибо» и в назначенные дни появляется сама (src/domain/personal.ts, ARINA_DAYS).
// У браузерных проверок всегда новый профиль, поэтому нажимаем «Спасибо», как человек, если она загородила кнопки.
export const thankArina = (page) => page.addLocatorHandler(page.locator('.arina-note'), async (n) => { await n.getByRole('button', { name: 'Спасибо' }).click(); });
