import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { shortDate } from './format'

export default function Chart({ data, metric, label }: { data: { day: string; minutes: number; reviews: number }[]; metric: 'minutes' | 'reviews'; label: string }) {
  return <ResponsiveContainer width="100%" height={185}>
        <BarChart data={data.map((day) => ({ ...day, label: shortDate(day.day) }))} margin={{ left: -20, right: 8, top: 4, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
          <XAxis dataKey="label" stroke="var(--dim)" tickLine={false} fontSize={11} />
          <YAxis stroke="var(--dim)" tickLine={false} allowDecimals={false} fontSize={11} />
          <Tooltip contentStyle={{ background: 'var(--panel-soft)', borderColor: 'var(--line)', color: 'var(--text)' }} cursor={{ fill: 'var(--hover)' }} />
          <Bar dataKey={metric} name={label} radius={[5, 5, 0, 0]} fill="var(--violet)" maxBarSize={24} />
        </BarChart>
      </ResponsiveContainer>
}
