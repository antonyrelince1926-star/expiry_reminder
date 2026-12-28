# Verification

Build the WAR with the project's JDK and Maven:

```sh
mvn clean package
```

For a local smoke test, initialize MySQL using `database/schema.sql` and `database/seed.sql`, deploy `target/ExpiryBox.war` to Tomcat 10.1+, and verify:

1. The inventory page loads and shows the seeded items.
2. Search, category, and expiry-status filters narrow the list.
3. A valid product can be added, edited, quantity-incremented, marked consumed, and deleted.
4. Invalid dates and non-positive quantities are rejected.
5. A product name containing HTML markup is displayed as text.
6. A product mutation without a valid session form token is rejected.
7. Reminder settings are persisted; the scheduler creates no duplicate alert for the same product and date.
8. CSV export contains only name, expiry date, quantity, and category; restore accepts the same four fields.
9. The add and edit screens contain only name, expiry date, quantity, and category fields.
10. The High alert navigation shows only active items expiring from today through three days from today, inclusive.

There are no automated test dependencies or committed automated tests in this repository.
