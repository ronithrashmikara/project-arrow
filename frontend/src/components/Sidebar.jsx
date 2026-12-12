import { NavLink } from 'react-router-dom'

const links = [
  ['Overview', '/'],
  ['Hotels', '/hotels'],
  ['Users & roles', '/users'],
  ['Emission factors', '/factors'],
  ['Smart classifier', '/classifier'],
  ['Peer groups', '/peer-groups'],
  ['Audit logs', '/audit'],
  ['Reminders', '/reminders'],
]

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <NavLink to="/" className="brand">
        <img className="brand-mark" src="/arrow-mark.png" alt="" />
        <span>Project Arrow<small>Admin portal</small></span>
      </NavLink>
      <nav aria-label="Admin navigation">
        {links.map(([name, path]) => (
          <NavLink key={path} to={path} end={path === '/'}>
            {name}
          </NavLink>
        ))}
      </nav>
    </aside>
  )
}
