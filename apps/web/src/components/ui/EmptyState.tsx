export function EmptyState({ message }: { message: string }) {
  return (
    <div className="hatch-empty rounded-[10px] px-4 py-10 text-center text-sm text-soft-sea-glass">
      {message}
    </div>
  )
}