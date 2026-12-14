#include "main_window.hpp"
#include "mongo_schema.hpp"

#include <QApplication>
#include <QMessageBox>

#include <bsoncxx/builder/basic/array.hpp>
#include <bsoncxx/builder/basic/document.hpp>
#include <mongocxx/client.hpp>
#include <mongocxx/collection.hpp>
#include <mongocxx/instance.hpp>
#include <mongocxx/options/update.hpp>
#include <mongocxx/uri.hpp>

#include <cstdlib>
#include <memory>
#include <stdexcept>

namespace {

QString envOr(const char* key, const QString& fallback) {
    const char* value = std::getenv(key);
    return value && *value ? QString::fromUtf8(value) : fallback;
}

void initializeIntakeFields(PgDatabase& pg, mongocxx::database& db) {
    using bsoncxx::builder::basic::kvp;
    using bsoncxx::builder::basic::make_document;

    const auto categories = pg.query("SELECT id FROM device_category ORDER BY id");
    if (categories.isEmpty()) return;

    bsoncxx::builder::basic::array categoryIds;
    for (const auto& category : categories) categoryIds.append(category.value("id").toInt());

    auto definitions = db["parameter_definitions"];
    mongocxx::options::update options;
    options.upsert(true);
    const auto setField = [&](const char* name, bool required) {
        definitions.update_one(make_document(kvp("scope", "intake"), kvp("name", name)),
            make_document(kvp("$set", make_document(kvp("type", "string"),
                kvp("required", required), kvp("category_ids", categoryIds.view())))), options);
    };
    setField("external_condition", true);
    // Keep previously recorded screen observations editable.
    setField("screen_condition", false);
}

}

int main(int argc, char** argv) {
    QApplication app(argc, argv);
    QApplication::setApplicationName("Сервисный центр");
    QApplication::setOrganizationName("Учебный проект БД");

    try {
        const QString pgConninfo = envOr(
            "DMS_PG_CONNINFO",
            "host=localhost port=5432 dbname=service_center user=app_user");
        const QString mongoUri = envOr("DMS_MONGO_URI", "mongodb://localhost:27017");
        const QString mongoName = envOr("DMS_MONGO_DB", "service_center");

        PgDatabase pg(pgConninfo);
        mongocxx::instance mongoInstance{};
        mongocxx::client mongoClient{mongocxx::uri{mongoUri.toStdString()}};
        auto mongoDb = mongoClient[mongoName.toStdString()];
        mongo_schema::initialize(mongoDb);
        initializeIntakeFields(pg, mongoDb);

        Actor actor;
        if (!MainWindow::chooseActor(pg, actor)) return 0;

        MainWindow window(pg, mongoDb, actor);
        window.show();
        return app.exec();
    } catch (const std::exception& error) {
        QMessageBox::critical(nullptr, "Не удалось запустить приложение",
                              QString::fromUtf8(error.what()));
        return 1;
    }
}
