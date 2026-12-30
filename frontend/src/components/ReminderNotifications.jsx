import {useEffect,useState} from 'react'
import {Link,useLocation} from 'react-router-dom'
import {request} from '../lib/api'
import './ReminderNotifications.css'

export default function ReminderNotifications(){
  const [rows,setRows]=useState([])
  const [seen,setSeen]=useState([])
  const location=useLocation()
  const [openLocation,setOpenLocation]=useState(null)
  const [desktop,setDesktop]=useState(
    ()=>window.matchMedia('(min-width: 601px)').matches
  )
  useEffect(()=>{
    const media=window.matchMedia('(min-width: 601px)')
    const update=e=>setDesktop(e.matches)
    media.addEventListener('change',update)
    return ()=>media.removeEventListener('change',update)
  },[])
  const [initial,setInitial]=useState(true)
  useEffect(()=>{
    let active=true
    const controller=new AbortController()
    async function refresh(){
      try{
        const data=await request('/admin/reminders?window_days=30',{signal:controller.signal})
        if(active&&Array.isArray(data)){setRows(data);setInitial(false)}
      } catch { /* Reminder polling must not interrupt the current page. */ }
    }
    refresh()
    const timer=window.setInterval(refresh,60000)
    return ()=>{active=false;controller.abort();window.clearInterval(timer)}
  },[])
  const identity=row=>[row.id,row.severity,row.due_date??''].join(':')
  const unread=rows.filter(row=>!seen.includes(identity(row)))
  // Initial and newly appearing reminders show a dismissible non-modal notification.
  const visible=openLocation===location.key||
    (desktop&&location.pathname==='/'&&!initial&&unread.length>0)
  function dismiss(){
    setSeen(old=>[...new Set([...old,...rows.map(identity)])])
    setOpenLocation(null)
  }
  return <aside className="arrow-reminder-widget" aria-label="Registration notifications">
    <button type="button" className="arrow-bell" aria-label={`Reminders, ${unread.length} unread`} aria-expanded={visible} onClick={()=>{if(visible)dismiss();else setOpenLocation(location.key)}}>
      <span aria-hidden="true">🔔</span> {unread.length}
    </button>
    {visible&&<section role="region" aria-label="Registration reminders" className="arrow-reminder-popup">
      <div className="arrow-reminder-heading"><strong>Registration reminders</strong><button type="button" onClick={dismiss} aria-label="Dismiss reminders">×</button></div>
      <p>{rows.length} active · {unread.length} unread in this session</p>
      {rows.length===0?<p>No active reminders.</p>:<ul>{rows.slice(0,5).map(row=><li key={identity(row)}><strong>{row.hotel_name}</strong><small>{row.message} · {row.severity}</small></li>)}</ul>}
      <Link to="/reminders" onClick={dismiss}>View all reminders</Link>
    </section>}
  </aside>
}
