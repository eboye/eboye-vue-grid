import { expect, test } from '@playwright/test'

const base = process.env.STORYBOOK_URL ?? 'http://localhost:6006'

test('content-sized rows follow independent lists while adjacent and pinned cells align', async ({
  page,
}) => {
  await page.goto(`${base}/iframe.html?id=grid-row-heights--mixed-heights&viewMode=story`)
  const grid = page.getByRole('grid', { name: 'Task list' })
  const row = (id: number) => grid.locator(`[data-row-key="${id}"]`)
  const focusRow = row(5)
  const pinnedCell = focusRow.getByRole('gridcell', { name: 'Task 5' })
  const steps = focusRow.getByRole('button', { name: 'Steps' })
  const notes = focusRow.getByRole('button', { name: 'Notes' })
  const measure = async () => {
    const boxes = await focusRow.getByRole('gridcell').evaluateAll((cells) =>
      cells.map((cell) => {
        const { top, bottom, height } = cell.getBoundingClientRect()
        return { top, bottom, height }
      }),
    )
    expect(boxes).toHaveLength(4)
    for (const box of boxes) expect(box).toEqual(boxes[0])
    const previous = await row(4).getByRole('gridcell').first().boundingBox()
    const next = await row(6).getByRole('gridcell').first().boundingBox()
    expect(boxes[0]!.top).toBeCloseTo(previous!.y + previous!.height, 1)
    expect(boxes[0]!.bottom).toBeCloseTo(next!.y, 1)
    return boxes[0]!.height
  }

  await expect(grid.locator('[data-row-key]')).toHaveCount(10)
  await expect(row(4).getByRole('gridcell').first()).toHaveCSS('height', '32px')
  await expect(pinnedCell).toHaveCSS('position', 'sticky')
  const closed = await measure()
  await steps.click()
  const stepsOnly = await measure()
  expect(stepsOnly).toBeGreaterThan(closed)
  await notes.click()
  const both = await measure()
  expect(both).toBeGreaterThan(stepsOnly)
  await steps.click()
  expect(await measure()).toBeCloseTo(both, 1)
  await notes.click()
  expect(await measure()).toBeCloseTo(closed, 1)

  const pinnedX = (await pinnedCell.boundingBox())!.x
  await grid.evaluate((el) => (el.scrollLeft = 80))
  expect(await grid.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  expect((await pinnedCell.boundingBox())!.x).toBeCloseTo(pinnedX, 1)
  expect(await measure()).toBeCloseTo(closed, 1)
})

test('virtual rows continue to use the virtual row height', async ({ page }) => {
  await page.goto(`${base}/iframe.html?id=grid-row-heights--virtual-rows&viewMode=story`)
  const grid = page.getByRole('grid', { name: 'Task list' })
  await expect(grid.locator('[data-row-key="4"] > [data-col-key="name"]')).toHaveCSS(
    'height',
    '40px',
  )
  const stepsCell = grid.locator('[data-row-key="5"] > [data-col-key="steps"]')
  await stepsCell.getByRole('button', { name: 'Steps' }).click()
  await expect(stepsCell).toHaveCSS('height', '40px')
})
