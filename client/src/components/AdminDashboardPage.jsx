import React, { useCallback, useEffect, useState } from 'react';
import textLogo from '../assets/steel-barrel-lockup.svg';
import AdminSmsPanel from './AdminSmsPanel';
import AdminDiscountsPanel from './AdminDiscountsPanel';
import { currency, logoutAdmin, useAdminApi } from './admin/adminApi';
import { confirmLeave } from './admin/UnsavedChanges';
import ComposeDialog from './admin/ComposeDialog';
import OrdersPanel, { ORDER_FILTERS } from './admin/OrdersPanel';
import ChatsPanel from './admin/ChatsPanel';
import TasksPanel from './admin/TasksPanel';
import MessagesPanel from './admin/MessagesPanel';
import CustomersPanel from './admin/CustomersPanel';
import MailingListPanel from './admin/MailingListPanel';
import UsersPanel from './admin/UsersPanel';
import { CampaignsPanel } from './admin/ProductsCampaignsPanels';
import CatalogPanel from './admin/CatalogPanel';
import ProductionPanel from './admin/ProductionPanel';
import OrderLayoutPanel from './admin/OrderLayoutPanel';
import SellablePanel from './admin/SellablePanel';
import TeamChatPanel from './admin/TeamChatPanel';
import GroupsPanel from './admin/GroupsPanel';
import SubscriptionsPanel from './admin/SubscriptionsPanel';
import ConnectionsPanel from './admin/ConnectionsPanel';
import NotificationsPanel from './admin/NotificationsPanel';
import SiteSetupPanel from './admin/SiteSetupPanel';
import SocialsPanel from './admin/SocialsPanel';
import StoresPanel from './admin/StoresPanel';
import NotificationBell from './admin/NotificationBell';

// Which tabs each role sees. Owners see everything.
const ALL = ['owner', 'manager', 'staff'];
const MANAGERS = ['owner', 'manager'];
const TABS = [
  { id: 'Orders', group: 'Work', roles: ALL },
  { id: 'Chats', group: 'Work', roles: ALL },
  { id: 'Tasks', group: 'Work', roles: ALL },
  { id: 'Team Chat', group: 'Work', roles: ALL },
  { id: 'Messages', group: 'Work', roles: ALL },
  { id: 'Customers', group: 'Customers', roles: MANAGERS },
  { id: 'Mailing List', group: 'Customers', roles: MANAGERS },
  { id: 'Subscriptions', group: 'Customers', roles: MANAGERS },
  { id: 'Discounts', group: 'Marketing', roles: MANAGERS },
  { id: 'Texts', group: 'Marketing', roles: MANAGERS },
  { id: 'Campaigns', group: 'Marketing', roles: MANAGERS },
  { id: 'Socials', group: 'Marketing', roles: MANAGERS },
  { id: 'Products', group: 'Inventory', roles: ALL },
  { id: 'Order Page', group: 'Website', roles: MANAGERS },
  { id: 'Production', group: 'Kitchen', roles: ALL },
  { id: 'Recipes', group: 'Kitchen', roles: ALL },
  { id: 'Merchandise', group: 'Inventory', roles: ALL },
  { id: 'Equipment', group: 'Inventory', roles: ALL },
  { id: 'Stores', group: 'Settings', roles: ALL },
  { id: 'Users', group: 'Settings', roles: ['owner'] },
  { id: 'Notifications', group: 'Settings', roles: ALL },
  { id: 'Connections', group: 'Settings', roles: ['owner'] },
  { id: 'Site Setup', group: 'Settings', roles: ['owner'] },
  { id: 'Groups', group: 'Settings', roles: MANAGERS }
];
const GROUPS = ['Work', 'Customers', 'Inventory', 'Kitchen', 'Marketing', 'Website', 'Settings'];

function readTab() {
  const hash = decodeURIComponent(window.location.hash.replace('#', ''));
  return TABS.some((tab) => tab.id === hash) ? hash : 'Orders';
}

function AdminDashboardPage() {
  const { session, request, authHeaders } = useAdminApi();
  const role = session?.admin?.role || 'owner';
  const [activeTab, setActiveTab] = useState(readTab);
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [draft, setDraft] = useState(null);
  const [taskPrefill, setTaskPrefill] = useState(null);
  const [focusOrderId, setFocusOrderId] = useState('');
  const [messagesKey, setMessagesKey] = useState(0);
  const [error, setError] = useState('');
  const [orderFilter, setOrderFilter] = useState('open');
  const [orderCounts, setOrderCounts] = useState({});
  const [navOpen, setNavOpen] = useState(false);
  const [team, setTeam] = useState([]);
  const [groups, setGroups] = useState([]);
  const [me, setMe] = useState(session?.admin?.id || '');
  const [chatUnread, setChatUnread] = useState(0);
  const [focusTaskId, setFocusTaskId] = useState('');
  const [focusThread, setFocusThread] = useState('');
  const [focusEmail, setFocusEmail] = useState('');

  const tabs = TABS.filter((tab) => tab.roles.includes(role));
  const badge = { Orders: overview?.openOrders, Chats: overview?.openChats, Tasks: overview?.myOpenTasks || overview?.openTasks, 'Team Chat': chatUnread };

  const loadOverview = useCallback(async () => {
    try {
      setOverview((await request('/overview')).totals);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  const loadUsers = useCallback(async () => {
    try {
      setUsers((await request('/users')).users || []);
    } catch {
      setUsers([]);
    }
    try {
      const payload = await request('/team');
      setTeam(payload.team || []);
      setGroups(payload.groups || []);
      setMe(payload.me || '');
    } catch {
      setTeam([]);
    }
  }, [request]);

  // Keeps the unread team-chat count current while you're elsewhere.
  const loadChatUnread = useCallback(async () => {
    try {
      setChatUnread((await request('/team/threads')).unread || 0);
    } catch {
      // ignore; the bell shows connection problems
    }
  }, [request]);

  useEffect(() => {
    if (!session?.token) {
      window.location.assign('/admin/login');
      return;
    }
    loadOverview();
    loadUsers();
    loadChatUnread();
    const timer = setInterval(() => {
      loadChatUnread();
      loadOverview();
    }, 30000);
    return () => clearInterval(timer);
  }, [session, loadOverview, loadUsers, loadChatUnread]);

  const openTab = async (id) => {
    if (id !== activeTab && !(await confirmLeave())) return;
    setActiveTab(id);
    setNavOpen(false);
    window.history.replaceState(null, '', `#${encodeURIComponent(id)}`);
  };

  const openOrder = (orderId) => {
    setFocusOrderId(orderId);
    openTab('Orders');
  };

  const openCustomer = (email) => {
    setFocusEmail(email);
    openTab('Customers');
  };

  // Where a notification's link goes.
  const follow = (link) => {
    if (!link) return;
    if (link.tab === 'Orders' && link.orderId) return openOrder(link.orderId);
    if (link.tab === 'Customers' && link.customerEmail) return openCustomer(link.customerEmail);
    if (link.tab === 'Tasks') setFocusTaskId(link.taskId || '');
    if (link.tab === 'Team Chat' || link.tab === 'Team') {
      setFocusThread(link.thread || 'team');
      return openTab('Team Chat');
    }
    if (tabs.some((tab) => tab.id === link.tab)) openTab(link.tab);
  };

  const addTask = (prefill) => {
    setTaskPrefill({ ...prefill, at: Date.now() });
    openTab('Tasks');
  };

  if (!session?.token) {
    return null;
  }

  const shared = { request, onCompose: setDraft, onRefreshOverview: loadOverview };

  return (
    <section className="admin-shell">
      <div className="section admin-section">
        <div className="admin-topbar">
          <img className="brand-wordmark brand-lockup" src={textLogo} alt="Steel Barrel Creamery" />
          <div className="admin-topbar-actions">
            <NotificationBell request={request} onOpen={follow} />
            <span>
              {session.admin?.name || session.admin?.email} · {role[0].toUpperCase() + role.slice(1)}
            </span>
            <button type="button" className="account-nav-button" onClick={async () => { if (await confirmLeave()) logoutAdmin(); }}>
              Logout
            </button>
          </div>
        </div>


        {error ? <p className="account-error">{error}</p> : null}

        <button type="button" className="admin-nav-toggle" onClick={() => setNavOpen((open) => !open)} aria-expanded={navOpen}>
          ☰ {activeTab}
        </button>

        <div className="admin-layout">
          <nav className={`admin-nav${navOpen ? ' is-open' : ''}`} aria-label="Back office">
            {GROUPS.map((group) => {
              const items = tabs.filter((tab) => tab.group === group);
              if (!items.length) return null;
              return (
                <div className="admin-nav-group" key={group}>
                  <span className="admin-nav-heading">{group}</span>
                  {items.map((tab) => (
                    <React.Fragment key={tab.id}>
                      <button
                        type="button"
                        className={`admin-nav-item${activeTab === tab.id ? ' is-active' : ''}`}
                        aria-current={activeTab === tab.id ? 'page' : undefined}
                        onClick={() => openTab(tab.id)}
                      >
                        <span>{tab.id}</span>
                        {badge[tab.id] ? <span className="admin-nav-count">{badge[tab.id]}</span> : null}
                      </button>
                      {tab.id === 'Orders' && activeTab === 'Orders' ? (
                        <div className="admin-nav-sub">
                          {ORDER_FILTERS.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              className={`admin-nav-subitem${orderFilter === entry.id ? ' is-active' : ''}`}
                              onClick={() => {
                                setOrderFilter(entry.id);
                                setNavOpen(false);
                              }}
                            >
                              <span>{entry.label}</span>
                              <span className="admin-nav-subcount">{orderCounts[entry.id] || 0}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </React.Fragment>
                  ))}
                </div>
              );
            })}
          </nav>

          <div className="admin-main">
            {overview ? (
              <div className="admin-stat-strip">
                <span>
                  <strong>{overview.openOrders}</strong> open orders
                </span>
                <span>
                  <strong>{currency(overview.amountDue)}</strong> to collect
                </span>
                <span>
                  <strong>{overview.openChats}</strong> open chats
                </span>
                <span>
                  <strong>{overview.openTasks}</strong> open tasks
                </span>
                <span>
                  <strong>{overview.subscribers}</strong> on mailing list
                </span>
              </div>
            ) : null}
          {activeTab === 'Orders' ? <OrdersPanel {...shared} onAddTask={addTask} focusOrderId={focusOrderId} filter={orderFilter} onFilterChange={setOrderFilter} onCounts={setOrderCounts} team={team} groups={groups} me={me} role={role} /> : null}
          {activeTab === 'Chats' ? <ChatsPanel {...shared} onOpenOrder={openOrder} /> : null}
          {activeTab === 'Tasks' ? <TasksPanel {...shared} team={team} groups={groups} me={me} role={role} prefill={taskPrefill} focusTaskId={focusTaskId} onOpenOrder={openOrder} /> : null}
          {activeTab === 'Team Chat' ? <TeamChatPanel request={request} team={team} groups={groups} me={me} focusThread={focusThread} onOpenOrder={openOrder} onOpenCustomer={openCustomer} onUnread={setChatUnread} /> : null}
          {activeTab === 'Messages' ? <MessagesPanel request={request} onOpenOrder={openOrder} refreshKey={messagesKey} /> : null}
          {activeTab === 'Customers' ? <CustomersPanel {...shared} onOpenOrder={openOrder} focusEmail={focusEmail} team={team} groups={groups} me={me} /> : null}
          {activeTab === 'Mailing List' ? <MailingListPanel request={request} /> : null}
          {activeTab === 'Connections' ? <ConnectionsPanel request={request} /> : null}
          {activeTab === 'Notifications' ? <NotificationsPanel request={request} /> : null}
          {activeTab === 'Site Setup' ? <SiteSetupPanel request={request} /> : null}
          {activeTab === 'Socials' ? <SocialsPanel request={request} authHeaders={authHeaders} /> : null}
          {activeTab === 'Subscriptions' ? <SubscriptionsPanel request={request} onCompose={setDraft} onOpenOrder={openOrder} /> : null}
          {activeTab === 'Discounts' ? <AdminDiscountsPanel authHeaders={authHeaders} /> : null}
          {activeTab === 'Texts' ? <AdminSmsPanel authHeaders={authHeaders} /> : null}
          {activeTab === 'Campaigns' ? <CampaignsPanel request={request} /> : null}
          {activeTab === 'Products' ? <SellablePanel key="products" request={request} canEdit={role !== 'staff'} authHeaders={authHeaders} /> : null}
          {activeTab === 'Merchandise' ? <SellablePanel key="merchandise" mode="merchandise" request={request} canEdit={role !== 'staff'} authHeaders={authHeaders} /> : null}
          {activeTab === 'Order Page' ? <OrderLayoutPanel request={request} /> : null}
          {activeTab === 'Production' ? <ProductionPanel request={request} onOpenOrder={openOrder} canEdit={role !== 'staff'} /> : null}
          {activeTab === 'Recipes' ? <CatalogPanel key="recipes" request={request} canEdit={role !== 'staff'} authHeaders={authHeaders} /> : null}
          {activeTab === 'Equipment' ? <CatalogPanel key="equipment" mode="equipment" request={request} canEdit={role !== 'staff'} authHeaders={authHeaders} /> : null}
          {activeTab === 'Users' ? <UsersPanel request={request} users={users} groups={groups} currentUser={session.admin} onChanged={loadUsers} onCompose={setDraft} /> : null}
          {activeTab === 'Stores' ? <StoresPanel request={request} canEdit={role !== 'staff'} /> : null}
          {activeTab === 'Groups' ? <GroupsPanel request={request} team={team} groups={groups} onChanged={loadUsers} /> : null}
          </div>
        </div>
      </div>

      <ComposeDialog
        draft={draft}
        request={request}
        onClose={() => setDraft(null)}
        onSent={() => {
          setMessagesKey((key) => key + 1);
          if (draft?.onSent) draft.onSent();
        }}
      />
    </section>
  );
}

export default AdminDashboardPage;
