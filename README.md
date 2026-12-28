# ExpiryBox

ExpiryBox is a Java-based product expiry and freshness tracking web application. It helps users keep track of stored products, identify items that are expiring soon, and manage inventory through a simple web interface.

## Features

- **Inventory management:** View and manage saved products.
- **Quick item entry:** Add an item using its name, expiry date, quantity, and category.
- **Expiry alerts:** Quickly identify products expiring today or within the next three days.
- **Expiry filters:** Filter inventory based on expiry status.
- **Daily in-app reminders:** Review products that need attention.
- **Reminder settings:** Configure reminder preferences.
- **CSV import and export:** Import inventory data from a CSV file and export the current inventory.
- **Theme and form interactions:** Browser-side interactions using vanilla JavaScript.

> **Demo limitation:** The current demo inventory uses the seeded user with ID `1`. Login and offline browser recovery are not included.

## Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Page structure |
| CSS3 | Styling and layout |
| JavaScript (Vanilla) | Client-side interactions |
| Java 17+ | Server-side application logic |
| Jakarta Servlets 6.0 | HTTP request handling |
| JSP | Server-rendered pages |
| JDBC | Java-to-MySQL connectivity |
| MySQL 8.0+ | Inventory data storage |
| Apache Tomcat 10.1+ | Java web application server |
| Apache Maven 3.8+ | Build and dependency management |

The application is packaged as a WAR file. JSP renders the interface, local CSS handles styling, and vanilla JavaScript handles browser-side theme and form behavior. The project does not use a JavaScript framework or a separate frontend build tool.

## Project Structure

```text
expiry_reminder/
├── database/
│   ├── schema.sql
│   └── seed.sql
├── docs/
├── src/
│   └── main/
├── .env.example
├── .gitignore
├── pom.xml
└── README.md
```

## Prerequisites

- JDK 17 or newer
- Apache Maven 3.8+
- MySQL Server 8.0+
- Apache Tomcat 10.1+

Make sure `java`, `mvn`, and `mysql` are available from your terminal.

## Setup and Run Locally

### 1. Clone the repository

```bash
git clone https://github.com/antonyrelince1926-star/expiry_reminder.git
cd expiry_reminder
```

### 2. Create and seed the MySQL database

Start MySQL, then run:

```bash
mysql -u root -p < database/schema.sql
mysql -u root -p < database/seed.sql
```

These scripts create the database structure and insert demo data. The seeded demo inventory is associated with user ID `1`.

### 3. Configure the database connection

The application supports these environment variables:

| Variable | Description |
|---|---|
| `DB_URL` | JDBC connection URL for MySQL |
| `DB_USERNAME` | MySQL username |
| `DB_PASSWORD` | MySQL password |

Example configuration for local MySQL:

```text
DB_URL=jdbc:mysql://localhost:3306/expirybox?useSSL=false&serverTimezone=UTC&characterEncoding=UTF-8
DB_USERNAME=root
DB_PASSWORD=your_password
```

The repository's current configuration defaults to `jdbc:mysql://localhost:3306/expirybox`, username `root`, and an empty password when overrides are not supplied. Set the environment variables to match your database configuration.

**Security:** Do not commit real database passwords or other secrets to GitHub. Keep local secrets out of version control and configure production secrets through your hosting provider's environment-variable settings.

### 4. Build the application

From the project root, run:

```bash
mvn clean package
```

The WAR file is generated at:

```text
target/ExpiryBox.war
```

### 5. Deploy to local Tomcat

1. Copy `target/ExpiryBox.war` into Tomcat's `webapps` directory.
2. Rename the copied file to `ROOT.war` if you want the application at the root context.
3. Start or restart Tomcat.
4. Open `http://localhost:8080/` in your browser.

Ensure MySQL is running and the configured MySQL user has permission to access the `expirybox` database.

## Database Configuration for Hosting

The local JDBC URL uses `localhost`, which refers to the machine running the application. In a cloud deployment, `localhost` refers to the application container—not your personal computer.

For a hosted deployment:

1. Provision a MySQL database reachable from the application host.
2. Create or identify a database user with the required permissions.
3. Configure `DB_URL`, `DB_USERNAME`, and `DB_PASSWORD` in the hosting provider's environment-variable settings.
4. Use the hosted database's hostname, port, database name, and required connection options in `DB_URL`.
5. Ensure the database network rules allow connections from the application host.
6. Run the schema and seed scripts against the hosted database if the application needs the demo schema and data.

Do not use your laptop's `localhost` address in the production database URL. Do not place credentials directly in source code or commit them to the repository.

## Current Scope and Limitations

- The current demo uses a seeded user with ID `1`.
- User login/authentication is not included.
- Offline browser recovery is not included.
- The application requires a reachable MySQL database.
- The application is built as a Java WAR and requires a compatible Jakarta Servlet container such as Tomcat 10.1+.

## Future Enhancements

Potential improvements include:

- User registration and authentication.
- User-specific inventory management.
- Configurable email or push notifications.
- Improved deployment automation and production monitoring.

## Repository

GitHub: https://github.com/antonyrelince1926-star/expiry_reminder
