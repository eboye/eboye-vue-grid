import type { Meta, StoryObj } from '@storybook/vue3-vite'
import RowHeightsFixture from './RowHeightsFixture.vue'

const meta = {
  title: 'Grid/Row heights',
  component: RowHeightsFixture,
} satisfies Meta<typeof RowHeightsFixture>

export default meta
type Story = StoryObj<typeof meta>

export const MixedHeights: Story = {}
export const VirtualRows: Story = { args: { virtual: true } }
