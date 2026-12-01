(function () {
  "use strict";

  const DATABASE_NAME = "la-consola-de-tom";
  const DATABASE_VERSION = 1;
  let databasePromise;

  function openDatabase() {
    if (!("indexedDB" in window)) {
      return Promise.reject(new Error("Este navegador no permite guardar juegos en el dispositivo."));
    }

    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains("games")) {
            const games = database.createObjectStore("games", { keyPath: "id" });
            games.createIndex("updatedAt", "updatedAt");
          }
          if (!database.objectStoreNames.contains("saveStates")) {
            database.createObjectStore("saveStates", { keyPath: "gameId" });
          }
        };

        request.onsuccess = () => {
          const database = request.result;
          database.onversionchange = () => database.close();
          resolve(database);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("Cierra otras pestañas de La Consola de Tom para actualizar el almacenamiento."));
      });
    }

    return databasePromise;
  }

  async function runTransaction(storeNames, mode, operation) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeNames, mode);
      let result;

      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("No se pudo completar la operación de almacenamiento."));

      try {
        result = operation(transaction);
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  }

  async function runRequest(storeNames, mode, operation) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeNames, mode);
      const request = operation(transaction);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error || new Error("No se pudo completar la lectura del almacenamiento."));
    });
  }

  async function listGames() {
    return runRequest("games", "readonly", (transaction) =>
      transaction.objectStore("games").getAll()
    );
  }

  async function getGame(id) {
    return runRequest("games", "readonly", (transaction) =>
      transaction.objectStore("games").get(id)
    );
  }

  async function putGame(game) {
    return runTransaction("games", "readwrite", (transaction) =>
      transaction.objectStore("games").put(game)
    );
  }

  async function deleteGame(id) {
    return runTransaction(["games", "saveStates"], "readwrite", (transaction) => {
      transaction.objectStore("games").delete(id);
      transaction.objectStore("saveStates").delete(id);
    });
  }

  async function putSaveState(gameId, state) {
    return runTransaction("saveStates", "readwrite", (transaction) =>
      transaction.objectStore("saveStates").put({
        gameId,
        state: state instanceof Blob ? state : new Blob([state]),
        updatedAt: Date.now()
      })
    );
  }

  async function getSaveState(gameId) {
    return runRequest("saveStates", "readonly", (transaction) =>
      transaction.objectStore("saveStates").get(gameId)
    );
  }

  window.TomDB = Object.freeze({
    listGames,
    getGame,
    putGame,
    deleteGame,
    putSaveState,
    getSaveState
  });
}());
