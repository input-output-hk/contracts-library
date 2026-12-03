use cardano/transaction.{OutputReference, Transaction}

pub type Action {
  Allow
  Deny
}

pub type KeyDatum {
  key: ByteArray,
}

validator action_gate {
  spend(
    datum: Option<KeyDatum>,
    action: Action,
    _own_ref: OutputReference,
    _self: Transaction,
  ) {
    expect Some(KeyDatum { key: _ }) = datum
    when action is {
      Allow -> True
      Deny -> False
    }
  }

  else(_) {
    fail
  }
}
